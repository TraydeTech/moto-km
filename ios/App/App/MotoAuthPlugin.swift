import Foundation
import Capacitor
import AuthenticationServices
import CryptoKit
import Security

/// Login do Moto KM: Keychain para a sessão, Sign in with Apple nativo e janela segura para OAuth (Google, PKCE).
/// Nenhum token é impresso em log.
@objc(MotoAuthPlugin)
public class MotoAuthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MotoAuthPlugin"
    public let jsName = "MotoAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInWithApple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAuthSession", returnType: CAPPluginReturnPromise)
    ]

    private let service = "br.motokm.app.auth"
    private var appleCall: CAPPluginCall?
    private var appleController: ASAuthorizationController?
    private var webSession: ASWebAuthenticationSession?

    override public func load() {
        // O Keychain sobrevive à desinstalação do app. Numa instalação nova, começa deslogado.
        let flag = "motokm.auth.installed"
        if !UserDefaults.standard.bool(forKey: flag) {
            let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
            SecItemDelete(q as CFDictionary)
            UserDefaults.standard.set(true, forKey: flag)
        }
    }

    // MARK: Keychain

    private func baseQuery(_ key: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: key]
    }

    @objc func getItem(_ call: CAPPluginCall) {
        guard let key = call.getString("key") else { return call.reject("key obrigatório") }
        var q = baseQuery(key)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        let status = SecItemCopyMatching(q as CFDictionary, &out)
        if status == errSecItemNotFound { return call.resolve() }   // sem valor: o JS lê como null
        guard status == errSecSuccess, let data = out as? Data, let value = String(data: data, encoding: .utf8) else {
            return call.reject("Keychain indisponível", "KEYCHAIN_\(status)")
        }
        call.resolve(["value": value])
    }

    @objc func setItem(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), let value = call.getString("value") else { return call.reject("key e value obrigatórios") }
        let data = Data(value.utf8)
        // Depois do primeiro desbloqueio: funciona após reiniciar o iPhone e com o app em segundo plano (GPS).
        let attrs: [String: Any] = [kSecValueData as String: data,
                                    kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        var status = SecItemUpdate(baseQuery(key) as CFDictionary, attrs as CFDictionary)
        if status == errSecItemNotFound {
            var q = baseQuery(key)
            q.merge(attrs) { $1 }
            status = SecItemAdd(q as CFDictionary, nil)
        }
        status == errSecSuccess ? call.resolve() : call.reject("Não consegui gravar no Keychain", "KEYCHAIN_\(status)")
    }

    @objc func removeItem(_ call: CAPPluginCall) {
        guard let key = call.getString("key") else { return call.reject("key obrigatório") }
        let status = SecItemDelete(baseQuery(key) as CFDictionary)
        (status == errSecSuccess || status == errSecItemNotFound) ? call.resolve() : call.reject("Keychain", "KEYCHAIN_\(status)")
    }

    // MARK: Sign in with Apple

    @objc func signInWithApple(_ call: CAPPluginCall) {
        guard let rawNonce = call.getString("nonce"), !rawNonce.isEmpty else { return call.reject("nonce obrigatório") }
        DispatchQueue.main.async {
            if let old = self.appleCall { old.reject("Substituído por outro login", "CANCELED") }
            self.appleCall = call
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            // A Apple recebe o SHA-256 do nonce; o Supabase recebe o nonce original e confere.
            request.nonce = SHA256.hash(data: Data(rawNonce.utf8)).map { String(format: "%02x", $0) }.joined()
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.appleController = controller
            controller.performRequests()
        }
    }

    // MARK: OAuth (Google com PKCE)

    @objc func openAuthSession(_ call: CAPPluginCall) {
        guard let s = call.getString("url"), let url = URL(string: s),
              let scheme = call.getString("callbackScheme") else { return call.reject("url e callbackScheme obrigatórios") }
        DispatchQueue.main.async {
            self.webSession?.cancel()
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callbackURL, error in
                self?.webSession = nil
                if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
                    return call.reject("Cancelado", "CANCELED")
                }
                guard let callbackURL = callbackURL else { return call.reject("Login não concluído", "FAILED") }
                call.resolve(["url": callbackURL.absoluteString])
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.webSession = session
            if !session.start() { self.webSession = nil; call.reject("Não consegui abrir o login", "FAILED") }
        }
    }

    fileprivate func anchor() -> ASPresentationAnchor {
        if let w = bridge?.webView?.window { return w }
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap { $0.windows }.first { $0.isKeyWindow } ?? ASPresentationAnchor()
    }
}

extension MotoAuthPlugin: ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { anchor() }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        defer { appleCall = nil; appleController = nil }
        guard let call = appleCall else { return }
        guard let cred = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = cred.identityToken, let token = String(data: tokenData, encoding: .utf8) else {
            return call.reject("A Apple não devolveu o token", "FAILED")
        }
        var result: [String: Any] = ["identityToken": token, "user": cred.user]
        if let email = cred.email { result["email"] = email }
        if let g = cred.fullName?.givenName { result["givenName"] = g }
        if let f = cred.fullName?.familyName { result["familyName"] = f }
        call.resolve(result)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        defer { appleCall = nil; appleController = nil }
        guard let call = appleCall else { return }
        if let e = error as? ASAuthorizationError, e.code == .canceled {
            return call.reject("Cancelado", "CANCELED")
        }
        call.reject("Sign in with Apple falhou", "FAILED")
    }
}

extension MotoAuthPlugin: ASWebAuthenticationPresentationContextProviding {
    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { anchor() }
}
