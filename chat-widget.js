// Floating chat. Only the launcher is created on load; the chat itself (chat-ui.js) is fetched
// the first time the launcher is approached or opened.

const base = new URL('.', import.meta.url);
const url = path => new URL(path, base).href;

// The full page, the news page and the games already have their own place for chat or need the space.
if (!/\/(portfolio-chat|news|play)(\.html)?\/?$/.test(location.pathname)) {
    let ui = null;
    let panel = null;
    let chat = null;
    let loading = false;

    const launcher = document.createElement('button');
    launcher.className = 'pcw-launcher';
    launcher.type = 'button';
    launcher.title = "Chat with Hitesh's AI";
    launcher.setAttribute('aria-label', "Chat with Hitesh's AI");
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-controls', 'pcwPanel');
    const face = new Image();
    face.src = url('images/Hitesh-icon-chat.webp');
    face.alt = '';
    face.decoding = 'async';
    face.loading = 'lazy';
    launcher.append(face);

    const warm = () => (ui ??= import(url('chat-ui.js')).catch(error => {
        ui = null;
        throw error;
    }));

    function close() {
        panel.hidden = true;
        launcher.setAttribute('aria-expanded', 'false');
        launcher.focus();
    }

    async function open() {
        if (loading) return;
        if (!panel) {
            loading = true;
            // Must not be a <section>: Formal mode restyles every body > section (relative, transparent).
            panel = document.createElement('div');
            panel.id = 'pcwPanel';
            panel.hidden = true;
            panel.className = 'pcw-panel';
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-modal', 'false');
            panel.setAttribute('aria-label', "Hitesh's AI assistant");
            panel.addEventListener('keydown', event => {
                if (event.key === 'Escape') close();
            });
            document.body.append(panel);
            try {
                const { mountChat } = await warm();
                chat = mountChat(panel, { variant: 'popup', fullPageHref: url('tools/portfolio-chat.html'), onClose: close });
            } catch {
                panel.remove();
                panel = null;
                return;
            } finally {
                loading = false;
            }
        }
        panel.hidden = false;
        launcher.setAttribute('aria-expanded', 'true');
        chat.focus();
    }

    launcher.addEventListener('click', open);
    launcher.addEventListener('pointerenter', () => warm().catch(() => {}), { once: true });
    launcher.addEventListener('focus', () => warm().catch(() => {}), { once: true });

    const styles = document.createElement('link');
    styles.rel = 'stylesheet';
    styles.href = url('chat-widget.css');
    styles.addEventListener('load', () => document.body.append(launcher));
    document.head.append(styles);
}
