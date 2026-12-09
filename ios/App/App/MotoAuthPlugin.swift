import Foundation
import Capacitor
import Security

/// Login do Moto KM: guarda a sessão (tokens do Supabase) no Keychain do iPhone.
/// Nenhum token é impresso em log.
@objc(MotoAuthPlugin)
public class MotoAuthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MotoAuthPlugin"
    public let jsName = "MotoAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeItem", returnType: CAPPluginReturnPromise)
    ]

    private let service = "br.motokm.app.auth"

    override public func load() {
        // O Keychain sobrevive à desinstalação do app. Numa instalação nova, começa deslogado.
        let flag = "motokm.auth.installed"
        if !UserDefaults.standard.bool(forKey: flag) {
            let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
            SecItemDelete(q as CFDictionary)
            UserDefaults.standard.set(true, forKey: flag)
        }
    }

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
        // Depois do primeiro desbloqueio: funciona após reiniciar o iPhone e com o app em segundo plano (GPS).
        let attrs: [String: Any] = [kSecValueData as String: Data(value.utf8),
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
}
