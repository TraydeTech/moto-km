import UIKit
import Capacitor

/// Ponte do Capacitor com os plugins próprios do app (o MotoAuth fica no target App, não no npm).
class MotoBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(MotoAuthPlugin())
    }
}
