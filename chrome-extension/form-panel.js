// The popup is the only holder of the transient review. Closing it clears the selection.
(function () {
  'use strict';
  const { applicationIdentity, portalPage, matchplyPage } = globalThis.MatchplyApplicationForm;
  const panel = document.getElementById('formPanel');
  const pairing = document.getElementById('pairingCard');
  const draftPanel = document.getElementById('draftPanel');
  const draftButton = document.getElementById('reviewDraft');
  const message = document.getElementById('formHint');
  const read = document.getElementById('formRead');
  const choices = document.getElementById('formChoices');
  const prepare = document.getElementById('formPrepare');
  const fill = document.getElementById('formFill');
  const execute = async (tabId, func, ...args) => {
    const [main] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
    return main?.result;
  };
  let epoch = 0;
  let current = null;
  let busy = false;
  const reset = () => {
    choices.replaceChildren();
    choices.hidden = true;
    prepare.hidden = true;
    fill.hidden = true;
    read.hidden = false;
  };

  globalThis.prepareMatchplyFormPanel = async function (base, enabled) {
    const run = ++epoch;
    current = null;
    panel.hidden = true;
    draftPanel.hidden = true;
    draftButton.onclick = null;
    pairing.open = true;
    reset();
    if (!enabled) return;
    try {
      const [tab] = await chrome.tabs.query({ currentWindow: true, active: true });
      const expected = applicationIdentity(tab?.url);
      if (!tab?.id || !expected || new URL(tab.url).origin === base) return;
      const origin = new URL(base);
      const candidates = await chrome.tabs.query({ currentWindow: true, url: origin.protocol + '//' + origin.hostname + '/dashboard/applications*' });
      const sources = candidates.filter(t => {
        if (!t.id || !t.url) return false;
        const url = new URL(t.url);
        return url.origin === base && (url.pathname === '/dashboard/applications' || url.pathname.startsWith('/dashboard/applications/offer/'));
      });
      if (sources.length > 15) {
        if (run !== epoch) return;
        panel.hidden = pairing.open = false;
        read.hidden = true;
        message.textContent = 'Hay demasiadas fichas abiertas. Cierra las que no necesites y vuelve a abrir la extensión.';
        return;
      }
      const jobs = await Promise.all(sources.map(async source => {
        try {
          const info = await execute(source.id, matchplyPage, base, 'inspect', null, []);
          return info && applicationIdentity(info.url) === expected ? { source: source.id, info } : null;
        } catch { return null; }
      }));
      const matches = jobs.filter(Boolean);
      if (run !== epoch) return;
      if (!matches.length) {
        if (!pairing.hidden && /^linkedin:\d{6,20}$/.test(expected)) {
          pairing.open = false;
          draftPanel.hidden = false;
          draftButton.onclick = () => globalThis.reviewMatchplyDraft(tab.id, tab.url, expected.slice('linkedin:'.length));
        }
        return;
      }
      panel.hidden = false;
      pairing.open = false;
      if (matches.length !== 1) {
        message.textContent = 'Hay varias fichas de esta oferta abiertas. Deja abierta solo la que quieras usar y vuelve a abrir la extensión.';
        read.hidden = true;
        return;
      }
      current = { ...matches[0], base, tabId: tab.id, href: tab.url, run };
      message.textContent = 'Usa la ficha de Matchply abierta para esta oferta. Solo se leen las preguntas visibles. No necesitas vincular la cuenta.';
      read.textContent = current.info.reviewed ? 'Revisar campos' : 'Preparar preguntas en Matchply';
    } catch { /* Contextual helper stays hidden outside a supported job. */ }
  };

  async function act(callback) {
    if (!current || busy) return;
    const session = current;
    busy = true;
    read.disabled = fill.disabled = prepare.disabled = true;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const stored = await chrome.storage.local.get(['matchplyExtensionEnabled']);
      if (stored.matchplyExtensionEnabled === false || tab?.id !== session.tabId || tab.url !== session.href ||
          session.run !== epoch) throw new Error();
      await callback(session);
    } catch {
      reset();
      message.textContent = 'No se pudo completar la revisión. Comprueba que sigues en la misma oferta y que su ficha está abierta en Matchply.';
    } finally {
      busy = false;
      read.disabled = prepare.disabled = false;
      updateFill();
    }
  }

  function updateFill() {
    const count = choices.querySelectorAll('input:checked').length;
    fill.disabled = !count || busy;
    fill.textContent = count === 1 ? 'Rellenar 1 campo' : 'Rellenar ' + count + ' campos';
  }

  async function openQuestions(session, questions) {
    const prompts = questions.map(({ question, options }) => ({ question, ...(options?.length ? { options } : {}) }));
    if (!prompts.length || session.run !== epoch) throw new Error();
    const accepted = await execute(session.source, matchplyPage, session.base, 'prepare', session.info, prompts);
    if (!accepted || session.run !== epoch) throw new Error();
    await chrome.tabs.update(session.source, { active: true });
  }

  read.addEventListener('click', () => void act(async session => {
    reset();
    const result = await execute(session.tabId, portalPage, session.href, null);
    if (!result || session.run !== epoch) throw new Error();
    if (result.ambiguous) {
      message.textContent = 'Hay varios formularios de candidatura. Deja abierto solo el que quieras rellenar.';
      return;
    }
    if (!result.questions.length) {
      message.textContent = 'No hay campos vacíos compatibles. Abre el formulario o pega las preguntas en la ficha de Matchply.';
      return;
    }
    const available = await execute(session.source, matchplyPage, session.base, 'answers', session.info, result.questions);
    if (!available?.length) {
      if (session.info.reviewed) {
        session.missing = result.questions;
        prepare.hidden = false;
        message.textContent = 'No hay respuestas confirmadas para estos campos. Puedes preparar las preguntas en Matchply.';
        return;
      }
      return openQuestions(session, result.questions);
    }
    if (session.run !== epoch) throw new Error();
    session.review = result.questions.flatMap(row => {
      const found = available.find(item => item.question === row.question);
      if (!found || (row.options?.length && !row.options.some(text => text.toLowerCase() === found.answer.toLowerCase()))) return [];
      return [{ ...row, answer: found.answer }];
    });
    session.missing = result.questions.filter(row => !session.review.some(answer => row.question === answer.question));
    message.textContent = 'Revisa lo que quieres introducir en ' + new URL(session.href).hostname + '. No se enviará la candidatura.';
    for (const [index, item] of session.review.entries()) {
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = String(index);
      check.checked = true;
      const text = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = item.question;
      text.append(title, document.createTextNode(item.answer));
      label.append(check, text);
      choices.append(label);
    }
    read.hidden = true;
    choices.hidden = fill.hidden = !session.review.length;
    prepare.hidden = !session.missing.length;
    if (result.skipped) message.textContent += ' Se omiten los campos ya rellenos o ambiguos.';
  }));
  choices.addEventListener('change', updateFill);
  prepare.addEventListener('click', () => void act(session => openQuestions(session, session.missing)));
  fill.addEventListener('click', () => void act(async session => {
    const selected = Array.from(choices.querySelectorAll('input:checked')).map(check => session.review[Number(check.value)]);
    if (!selected.length) return;
    // Re-read confirmed rows before writing so a stale popup cannot fill an edited or closed form.
    const latest = await execute(session.source, matchplyPage, session.base, 'verify', session.info, selected.map(({ question }) => ({ question })));
    if (!latest || session.run !== epoch || !selected.every(item =>
      latest.some(row => row.question === item.question && row.answer === item.answer))) throw new Error();
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active?.id !== session.tabId || active.url !== session.href || session.run !== epoch) throw new Error();
    const result = await execute(session.tabId, portalPage, session.href, selected);
    if (!result) throw new Error();
    reset();
    session.review = [];
    message.textContent = 'Campos rellenados: ' + result.filled + '. ' + (result.skipped ? 'Sin cambios: ' + result.skipped + '. ' : '') +
      'Revisa el formulario y completa lo que falte. No se ha enviado.';
  }));
})();
