// Optional popup-only helper. It uses activeTab and the Matchply page the user already has open.
// No account pairing, persistent answer cache, background scans or submissions.
(function () {
  'use strict';

  function applicationIdentity(raw) {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
      if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
        const pathId = url.pathname.match(/^\/jobs\/view\/(?:[^/]*-)?(\d{1,20})\/?$/)?.[1];
        const selected = url.searchParams.getAll('currentJobId');
        if (selected.length > 1 || (pathId && selected.length && selected[0] !== pathId)) return null;
        const id = pathId || (/^\/jobs(?:\/(?:search|collections)(?:\/[^/]*)*)?\/?$/.test(url.pathname) && selected[0]);
        return id && /^\d{1,20}$/.test(id) ? 'linkedin:' + id : null;
      }
      for (const key of Array.from(url.searchParams.keys())) {
        if (/^(utm_.+|trk|trackingId|refId|ref|source|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
      }
      url.searchParams.sort();
      const path = url.pathname.replace(/\/$/, '').replace(/\/apply$/, '');
      if ((!path || /^\/(?:jobs|careers|vacancies|apply)$/.test(path)) && !url.search) return null;
      if (url.hash && !/^#(?:apply|application|job-application|application-form)$/i.test(url.hash)) return null;
      return url.origin + path + url.search;
    } catch { return null; }
  }

  // Runs in the Matchply tab's isolated world. Only visible, confirmed rows matching an exact label are read.
  async function matchplyPage(base, action, expected, questions) {
    if (location.origin !== base) return null;
    const target = document.querySelector('[data-matchply-offer-id][data-matchply-offer-url]');
    if (!target) return null;
    const offerId = target.dataset.matchplyOfferId;
    const url = target.dataset.matchplyOfferUrl;
    const sameJob = () => location.pathname === '/dashboard/applications/offer/' + offerId ||
      (location.pathname === '/dashboard/applications' && target.matches('dialog[open][data-matchply-offer-id]') &&
        target.dataset.matchplyOfferId === offerId);
    if (!offerId || !sameJob()) return null;
    const dialog = document.querySelector('dialog[open][data-matchply-reviewed]');
    const reviewed = !!dialog && dialog.dataset.matchplyReviewed === offerId;
    if (action === 'inspect') return { offerId, url, reviewed };
    if (!expected || expected.offerId !== offerId || expected.url !== url) return null;
    if (action === 'prepare') {
      const event = new CustomEvent('matchply:prepare-questions', {
        cancelable: true, detail: JSON.stringify({ offerId, url, questions }),
      });
      return !window.dispatchEvent(event);
    }
    if (!reviewed || (action !== 'answers' && action !== 'verify')) return null;
    if (action === 'verify') {
      // The visible dialog might be stale after a deletion, an account switch or an edit in another tab.
      // The app checks its own server. No answers travel in the verification events.
      const eventName = 'matchply:verified:' + crypto.randomUUID();
      const confirmed = await new Promise(resolve => {
        const done = event => {
          clearTimeout(timer);
          window.removeEventListener(eventName, done);
          resolve(event?.detail === true);
        };
        const timer = setTimeout(done, 9000);
        window.addEventListener(eventName, done);
        if (window.dispatchEvent(new CustomEvent('matchply:verify-answers', { cancelable: true, detail: eventName }))) done();
      });
      if (!confirmed || !dialog.isConnected || !dialog.open || dialog.dataset.matchplyReviewed !== offerId ||
          !target.isConnected || target.dataset.matchplyOfferUrl !== url || !sameJob()) return null;
    }
    const clean = value => String(value).normalize('NFC').trim().replace(/\s+/g, ' ')
      .replace(/^¿\s*/, '').replace(/[?:*\s]+$/, '').toLocaleLowerCase();
    const available = Array.from(dialog.querySelectorAll('[data-matchply-question]'));
    return questions.flatMap(({ question }) => {
      const rows = available.filter(row => clean(row.dataset.matchplyQuestion) === clean(question));
      if (rows.length !== 1) return [];
      const field = rows[0].querySelector('[data-matchply-answer]');
      if (!field?.getClientRects().length) return [];
      const answer = (field.value ?? field.textContent ?? '').trim();
      return answer && answer.length <= 3000 ? [{ question, answer }] : [];
    });
  }

  // Runs in the job tab's isolated world. A read returns labels and options, never page values.
  function portalPage(href, selections) {
    if (location.href !== href || location.protocol !== 'https:') return null;
    const tidy = text => String(text || '').replace(/\s+/g, ' ').trim()
      .replace(/\s*(?:\*+|\((?:required|obligatori[oa])\))\s*$/i, '').trim();
    const visible = field => {
      if (!field.isConnected || !field.getClientRects().length ||
          field.closest('[hidden],[inert],[aria-hidden=true],[aria-disabled=true],[disabled],[readonly]')) return false;
      const rect = field.getBoundingClientRect();
      if (rect.width < 5 || rect.height < 5 || rect.right <= 0 || rect.left >= window.innerWidth) return false;
      for (let el = field; el; el = el.parentElement) {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0) return false;
      }
      return true;
    };
    const manual = /\b(?:password|contrasena|passcode|codigo de verificacion|verification code|one time code|otp|captcha|dni|nie|ssn|passport|pasaporte|national id|social security|seguridad social|iban|bank|banking|bancari[oa]|credit card|tarjeta|consent(?:imiento)?|privacidad|privacy|acepto|i agree|terms|terminos|certifico|i certify|firma|signature|genero|gender|pronouns|pronombres|sexo|sex|sexual|raza|race|ethnic(?:ity)?|etnia|veteran|veterano|disability|discapacidad|medical|salud|health|religion|religious|political|birth(?:day)?|nacimiento|age|edad|estado civil|marital|nacionalidad|nationality|criminal|security answer|search|buscar)\b/;
    const labelOf = field => {
      const label = field.labels?.[0];
      const refs = (field.getAttribute('aria-labelledby') || '').split(/\s+/)
        .map(id => document.getElementById(id)?.innerText).filter(Boolean).join(' ');
      const clone = label?.cloneNode(true);
      clone?.querySelectorAll('input,textarea,select,script,style,[hidden],[aria-hidden=true]').forEach(node => node.remove());
      return tidy(clone?.textContent || refs || field.getAttribute('aria-label'));
    };
    const applicationOwner = field => {
      const owner = field.closest('form,[role=form],.jobs-easy-apply-content,[role=dialog]');
      if (!owner || (field.form && !owner.contains(field.form) && !field.form.contains(owner)) ||
          (field.hasAttribute('form') && field.form !== owner) ||
          owner.querySelector('input[type=password]') || field.form?.querySelector('input[type=password]')) return null;
      const tag = [owner.id, owner.className, owner.getAttribute('aria-label'), owner.getAttribute('action'),
        owner.getAttribute('name'), owner.querySelector('h1,h2,h3,button[type=submit]')?.innerText].join(' ');
      if (/(?:newsletter|subscribe|search|login|sign[-_ ]?(?:in|up)|alert|feedback|suscri|contact[-_ ]?us|busca[rd])/i.test(tag)) return null;
      if (!/apply|application|candidate|vacancy|career|recruit|postul|candidatur|solicitud|job[-_ ]?form/i.test(tag) &&
          !owner.closest('.jobs-easy-apply-content') && !owner.querySelector('input[type=file]')) return null;
      return owner;
    };
    const eligible = field => {
      if (!['text','email','tel','url','number','textarea','select-one'].includes(field.type) ||
          field.tabIndex < 0 || field.disabled || field.readOnly || field.matches(':disabled') || !visible(field)) return false;
      if (!applicationOwner(field)) return false;
      const question = labelOf(field);
      const identity = [question, field.autocomplete, field.name, field.id].join(' ').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').replace(/[_-]/g, ' ').toLowerCase();
      return question.length >= 2 && question.length <= 400 && !manual.test(identity) &&
        !/^(?:current-password|new-password|cc-|one-time-code)/i.test(field.autocomplete || '');
    };
    const empty = field => !field.value.trim();
    const fields = Array.from(document.querySelectorAll('input,textarea,select')).slice(0, 300).filter(eligible);
    if (new Set(fields.map(applicationOwner)).size > 1) return { ambiguous: true, questions: [], filled: 0, skipped: fields.length };
    const key = text => text.normalize('NFC').toLowerCase().replace(/^¿\s*/, '').replace(/[?:*\s]+$/, '');
    const entries = fields.map(field => {
      const question = labelOf(field);
      const options = field.type === 'select-one' ? Array.from(field.options)
        .filter(o => o.value && !o.disabled && !o.closest('optgroup[disabled]')).map(o => tidy(o.textContent)) : undefined;
      const owner = applicationOwner(field);
      const fingerprint = JSON.stringify([owner.id, owner.getAttribute('action'), field.type, field.id, field.name, question, options]);
      return { field, question, options, fingerprint };
    }).filter(row => !row.options || (row.options.length > 0 && row.options.length <= 40 && row.options.every(s => s && s.length <= 120)));
    const unique = entries.filter(row => entries.filter(item => key(item.question) === key(row.question)).length === 1);
    const open = unique.filter(row => empty(row.field));
    if (!selections) return {
      questions: open.slice(0, 30).map(({ question, options, fingerprint }) => ({ question, options, fingerprint })),
      skipped: fields.length - Math.min(30, open.length),
    };
    let filled = 0;
    for (const { question, answer, fingerprint } of selections) {
      const row = open.find(item => item.question === question && item.fingerprint === fingerprint);
      if (!row || !answer || typeof answer !== 'string' || answer.length > 3000 || location.href !== href) continue;
      const field = row.field;
      if (!eligible(field) || labelOf(field) !== question || !empty(field) ||
          (field.maxLength >= 0 && answer.length > field.maxLength)) continue;
      let value = answer;
      if (field.type === 'select-one') {
        const matches = Array.from(field.options).filter(opt => opt.value && !opt.disabled && !opt.closest('optgroup[disabled]') &&
          tidy(opt.textContent).toLocaleLowerCase() === answer.toLocaleLowerCase());
        if (matches.length !== 1) continue;
        value = matches[0].value;
      } else {
        const probe = field.cloneNode(false);
        probe.value = value;
        if (probe.value !== value || !probe.validity.valid) continue;
      }
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set;
      if (!setter) continue;
      setter.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
      if (field.value === value) filled++;
    }
    return { filled, skipped: selections.length - filled };
  }

  globalThis.MatchplyApplicationForm = { applicationIdentity, portalPage, matchplyPage };
  if (typeof module !== 'undefined') module.exports = globalThis.MatchplyApplicationForm;
})();
