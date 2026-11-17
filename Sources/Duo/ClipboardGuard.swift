import AppKit
import SwiftTerm

/// Copiar só com Cmd+C.
///
/// Com o mouse tracking ligado, quem faz a seleção é o Claude Code, não o SwiftTerm:
/// ao soltar o botão ele manda o texto selecionado por OSC 52, e o SwiftTerm escreve
/// direto no pasteboard (`LocalProcessTerminalView.clipboardCopy`). O resultado é
/// "selecionou, copiou", que é o que não queremos.
///
/// O `LocalProcessTerminalView` é o próprio `terminalDelegate` e o `clipboardCopy`
/// dele não é `open`, então não dá para sobrescrever. Este intermediário assume o
/// lugar de delegate, repassa tudo para a view e só desvia o OSC 52: quando ele chega
/// logo depois de um gesto de mouse no painel, é cópia-ao-selecionar e o texto fica
/// guardado no painel para o Cmd+C; fora disso (o /copy do Claude Code, um vim
/// remoto), é um pedido explícito de cópia e vai para o pasteboard como antes.
@MainActor
final class ClipboardGuard: TerminalViewDelegate {
    private unowned let view: PaneTerminalView
    /// A view como delegate, para repassar pela tabela do protocolo (inclusive os
    /// métodos que caem na implementação padrão).
    private var target: TerminalViewDelegate { view }

    init(view: PaneTerminalView) {
        self.view = view
    }

    func clipboardCopy(source: TerminalView, content: Data) {
        guard let text = String(bytes: content, encoding: .utf8) else { return }
        if view.isSelectionGesture {
            view.heldSelection = (text, Date())
        } else {
            target.clipboardCopy(source: source, content: content)
        }
    }

    // MARK: Repasse para a view

    func sizeChanged(source: TerminalView, newCols: Int, newRows: Int) {
        target.sizeChanged(source: source, newCols: newCols, newRows: newRows)
    }

    func setTerminalTitle(source: TerminalView, title: String) {
        target.setTerminalTitle(source: source, title: title)
    }

    func hostCurrentDirectoryUpdate(source: TerminalView, directory: String?) {
        target.hostCurrentDirectoryUpdate(source: source, directory: directory)
    }

    func send(source: TerminalView, data: ArraySlice<UInt8>) {
        target.send(source: source, data: data)
    }

    func scrolled(source: TerminalView, position: Double) {
        target.scrolled(source: source, position: position)
    }

    func requestOpenLink(source: TerminalView, link: String, params: [String: String]) {
        target.requestOpenLink(source: source, link: link, params: params)
    }

    func bell(source: TerminalView) {
        target.bell(source: source)
    }

    func clipboardRead(source: TerminalView) -> Data? {
        target.clipboardRead(source: source)
    }

    func kittyClipboardCapabilities(source: TerminalView) -> KittyClipboardCapabilities {
        target.kittyClipboardCapabilities(source: source)
    }

    func kittyClipboardAvailableMimeTypes(source: TerminalView, location: KittyClipboardLocation) -> [String]? {
        target.kittyClipboardAvailableMimeTypes(source: source, location: location)
    }

    func kittyClipboardRead(source: TerminalView, location: KittyClipboardLocation,
                            mimeType: String) -> KittyClipboardReadResult? {
        target.kittyClipboardRead(source: source, location: location, mimeType: mimeType)
    }

    func kittyClipboardWrite(source: TerminalView, location: KittyClipboardLocation,
                             content: KittyClipboardWriteContent) -> KittyClipboardWriteResult {
        target.kittyClipboardWrite(source: source, location: location, content: content)
    }

    func kittyClipboardRequestPermission(source: TerminalView,
                                         request: KittyClipboardPermissionRequest) -> KittyClipboardPermissionResult {
        target.kittyClipboardRequestPermission(source: source, request: request)
    }

    func iTermContent(source: TerminalView, content: ArraySlice<UInt8>) {
        target.iTermContent(source: source, content: content)
    }

    func rangeChanged(source: TerminalView, startY: Int, endY: Int) {
        target.rangeChanged(source: source, startY: startY, endY: endY)
    }

    func programStatusChanged(source: TerminalView, records: [TerminalProgramStatus]) {
        target.programStatusChanged(source: source, records: records)
    }
}

extension PaneTerminalView {
    /// Quanto tempo depois de soltar o mouse um OSC 52 ainda conta como
    /// cópia-ao-selecionar (o texto passa pelo pty e pelo parser antes de chegar).
    static let selectionGestureWindow: TimeInterval = 2
    /// Validade do texto guardado. Um clique no painel também o descarta, porque
    /// desfaz a seleção do Claude Code.
    static let heldSelectionLifetime: TimeInterval = 120

    /// O botão do mouse está apertado no painel ou acabou de ser solto.
    var isSelectionGesture: Bool {
        if mouseIsDown { return true }
        guard let lastMouseUp else { return false }
        return Date().timeIntervalSince(lastMouseUp) < Self.selectionGestureWindow
    }

    /// A seleção feita pelo Claude Code, se ainda vale.
    var heldSelectionText: String? {
        guard let held = heldSelection else { return nil }
        guard Date().timeIntervalSince(held.at) < Self.heldSelectionLifetime else {
            heldSelection = nil
            return nil
        }
        return held.text
    }

    /// A seleção do SwiftTerm, quando há uma com texto.
    var terminalSelectionText: String? {
        guard let text = getSelection(), !text.isEmpty else { return nil }
        return text
    }

    func writeToPasteboard(_ text: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }
}
