(function () {
    'use strict';

    const form = document.querySelector('form[name="contact"]');
    if (!form) return;
    const status = document.getElementById('contactStatus');
    const submit = document.getElementById('contactSubmit');
    const MIN_FILL_MS = 3000;
    const COOLDOWN_MS = 60000;
    const MAX_LINKS = 2;
    const LINK = /(https?:\/\/|www\.)\S+/gi;
    let sending = false;
    let startedAt = 0;

    // Bots fill and submit instantly; people need a few seconds to write a message.
    form.addEventListener('input', () => { startedAt ||= Date.now(); });

    const show = (state, text) => {
        status.dataset.state = state;
        status.textContent = text;
    };

    const lastSent = () => {
        try { return Number(localStorage.getItem('contactSentAt')) || 0; } catch { return 0; }
    };

    function spamReason() {
        const { name, subject, message } = form.elements;
        if (form.elements['company-website'].value) return 'This message could not be submitted.';
        if (!startedAt || Date.now() - startedAt < MIN_FILL_MS) return 'That was quick! Please take a moment to review your message, then send it again.';
        if (/https?:\/\/|www\./i.test(name.value)) return 'Please enter your name without links.';
        const links = `${subject.value} ${message.value}`.match(LINK) || [];
        if (links.length > MAX_LINKS) return `Please include at most ${MAX_LINKS} links.`;
        if (Date.now() - lastSent() < COOLDOWN_MS) return 'Your last message was just sent. Please wait a minute before sending another.';
        return '';
    }

    form.addEventListener('submit', async event => {
        if (sending || !form.reportValidity()) {
            event.preventDefault();
            return;
        }
        const reason = spamReason();
        if (reason) {
            event.preventDefault();
            show('error', reason);
            return;
        }
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
        if (local) {
            event.preventDefault();
            show('error', 'This is a local preview, so nothing was sent. The form delivers messages on the live Netlify site.');
            return;
        }
        // Other hosts (e.g. a GitHub Pages copy) fall back to a normal POST to the Netlify site.
        if (!location.hostname.endsWith('.netlify.app')) return;
        event.preventDefault();

        sending = true;
        submit.disabled = true;
        form.setAttribute('aria-busy', 'true');
        show('sending', 'Sending your message...');
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetch('./contact-success.html', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams(new FormData(form)).toString(),
                signal: controller.signal
            });
            if (!response.ok) throw new Error('Submission was not accepted');
            form.reset();
            startedAt = 0;
            try { localStorage.setItem('contactSentAt', String(Date.now())); } catch { /* storage unavailable */ }
            show('success', 'Message received. Thank you for getting in touch.');
            window.soundSystem?.play?.('sent');
        } catch {
            show('error', 'Your message could not be sent. Your text is still here; please try again or use the email link.');
        } finally {
            clearTimeout(timeout);
            sending = false;
            submit.disabled = false;
            form.setAttribute('aria-busy', 'false');
        }
    });
})();
