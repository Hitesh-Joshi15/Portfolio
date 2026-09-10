(function () {
    'use strict';

    const form = document.querySelector('form[name="contact"]');
    if (!form) return;
    const status = document.getElementById('contactStatus');
    const submit = document.getElementById('contactSubmit');
    let sending = false;

    form.addEventListener('submit', async event => {
        if (form.elements['company-website'].value) {
            event.preventDefault();
            status.textContent = 'This message could not be submitted.';
            return;
        }
        const ajaxHost = location.hostname.endsWith('.netlify.app') || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
        if (!ajaxHost) return;
        event.preventDefault();
        if (sending || !form.reportValidity()) return;

        sending = true;
        submit.disabled = true;
        form.setAttribute('aria-busy', 'true');
        status.textContent = 'Sending your message...';
        status.dataset.state = 'sending';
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
            status.dataset.state = 'success';
            status.textContent = 'Message received. Thank you for getting in touch.';
        } catch {
            status.dataset.state = 'error';
            status.textContent = 'Your message could not be sent. Your text is still here; please try again or use the email link.';
        } finally {
            clearTimeout(timeout);
            sending = false;
            submit.disabled = false;
            form.setAttribute('aria-busy', 'false');
        }
    });
})();