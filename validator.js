(() => {
  'use strict';
  const $ = (selector, area = document) => area.querySelector(selector);
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const forms = [...document.querySelectorAll('form[data-mode]')];
  const result = $('#result'), details = $('#details'), again = $('#again');
  const modal = $('#guide'), copy = $('#copy'), auto = $('#auto');
  let mode = 0, pending = null, generation = 0;
  const byMode = i => document.getElementById(tabs[i].getAttribute('aria-controls'));

  $('#help').addEventListener('click', () => modal.showModal());
  $('#close').addEventListener('click', () => modal.close());
  modal.addEventListener('click', e => {
    const r = modal.getBoundingClientRect();
    if (e.target === modal && (e.clientX < r.left || e.clientX > r.right ||
        e.clientY < r.top || e.clientY > r.bottom)) modal.close();
  });

  function busy(form, state) {
    const button = $('.submit', form);
    const message = form === forms[0] ? 'Checking premium…' : 'Looking up order…';
    button.disabled = state;
    $('span', button).textContent = state ? message : button.dataset.idle;
    form.setAttribute('aria-busy',String(state));
    $('#busy').textContent = state ? message : '';
  }

  function stop() {
    generation++;
    if (!pending) return;
    pending.controller.abort();
    clearTimeout(pending.timeout);
    busy(pending.form, false);
    pending = null;
  }

  function message(form, text = '', invalid = false) {
    const label = $('.feedback', form);
    label.hidden = !text;
    label.classList.toggle('info', !invalid);
    label.textContent = text;
    const input = $('input', form);
    if (invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function update(form) {
    const filled = !!$('input', form).value;
    $('.clear', form).hidden = !filled;
    $('.paste', form).hidden = filled;
    message(form);
  }

  function resetResult() {
    result.hidden = true;
    details.replaceChildren();
    $('#outcome').textContent = '';
    $('#explain').textContent = '';
    $('.clipnote').textContent = '';
    $('span', copy).textContent = 'Copy linked email';
  }

  function select(index, focus = false) {
    if (mode === index && result.hidden) return;
    stop();
    resetResult();
    mode = index;
    tabs.forEach((t,i) => {
      t.setAttribute('aria-selected', String(i === mode));
      t.tabIndex = i === mode ? 0 : -1;
      byMode(i).hidden = i !== mode;
      update(forms[i]);
    });
    $('.tabs').classList.toggle('order', mode === 1);
    if (focus) $('input',forms[mode]).focus();
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', e => {
      const dest = { ArrowLeft:1-i, ArrowRight:1-i, Home:0, End:1 }[e.key];
      if (dest === undefined) return;
      e.preventDefault();
      select(dest);
      tabs[dest].focus();
    });
  });

  again.addEventListener('click', () => {
    const input = $('input', forms[mode]);
    if (result.dataset.status !== 'failure') input.value = '';
    select(mode, true);
    input.select();
  });

  function present(status, title, text, rows = []) {
    resetResult();
    byMode(mode).hidden = true;
    result.dataset.status = status;
    $('#outcome').textContent = title;
    $('#explain').textContent = text;
    details.hidden = rows.length === 0;
    for (const [name, value] of rows) {
      const row = document.createElement('div');
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      if (name === 'Linked email' && value) dd.id = 'user_email_text';
      dt.textContent = name;
      dd.textContent = value || 'Unavailable';
      row.append(dt,dd);
      details.append(row);
    }
    copy.hidden = !$('#user_email_text');
    $('#online').hidden = status !== 'preview';
    $('span',again).textContent = status === 'failure' ? 'Back to retry' :
      status === 'preview' ? 'Back' : mode === 1 ? 'Check another order' : 'Check another email';
    result.hidden = false;
    if (!modal.open) result.focus({preventScroll:true});
    const bounds = result.getBoundingClientRect();
    if (bounds.bottom > innerHeight || bounds.top < 0) result.scrollIntoView({block:'nearest'});
  }

  async function copyLinked() {
    const value = $('#user_email_text')?.textContent;
    if (!value) return;
    const token = generation;
    try {
      await navigator.clipboard.writeText(value);
      if (token !== generation) return;
      $('span',copy).textContent = 'Email copied';
      $('.clipnote').textContent = 'Linked email copied to your clipboard.';
    } catch {
      if (token === generation) $('.clipnote').textContent = 'Select the linked email and copy it manually.';
    }
  }
  copy.addEventListener('click',copyLinked);

  function readValue(v) {
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return typeof v === 'string' ? v.trim().slice(0,512) : '';
  }
  function readOrder(data, number) {
    const email = readValue(data?.userEmail);
    const days = readValue(data?.daysContain);
    const expiry = readValue(data?.userSubscriptionExpireTime);
    const purchase = readValue(data?.purchaseDate);
    if (!email && !expiry && !days && !purchase) throw new Error('Unexpected response');
    present('order','Order details','',[
      ['Order ID',number],['Linked email',email],['Premium days',days],
      ['Purchased',purchase],['Expires',expiry]
    ]);
    if (email && auto.checked) copyLinked();
  }

  function readAccount(data, email) {
    if (data?.premium === true) {
      present('active','Premium is active',email+' has an active GG Mouse Pro subscription.');
    } else if (data?.premium === false) {
      present('missing','No active premium','No active subscription was found for '+email+'.');
    } else throw new Error('Unexpected response');
  }

  async function lookup(e) {
    e.preventDefault();
    if (pending) return;
    const form = e.currentTarget, input = $('input',form);
    const order = form.dataset.mode === 'order';
    const value = order ? input.value.trim().toUpperCase() : input.value.trim();
    input.value = value;
    update(form);
    const valid = order ? /^GPA\.\d+(?:-\d+)+(?:\.\.\d+)?$/.test(value) :
      value && input.validity.valid && !/[\/\\?#\s]/.test(value);
    if (!valid) {
      message(form, order ? 'Enter the full order ID from your Google Play receipt, starting with GPA.' :
        'Enter your registered email, such as you@example.com.', true);
      input.focus();
      return;
    }
    // Local file previews never forward private values to a remote service.
    if (!['http:','https:'].includes(location.protocol)) {
      present('preview','Start the validator','Run Start-Validator.cmd in the extracted project folder, then enter your details in the browser window it opens.');
      return;
    }
    const token = ++generation, controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(),10000);
    pending = {controller,timeout,form};
    busy(form,true);
    try {
      const response = await fetch('/api/lookup', {
        method:'POST', credentials:'omit', mode:'same-origin',
        signal:controller.signal, cache:'no-store', redirect:'error',
        referrerPolicy:'no-referrer', headers:{ Accept:'application/json', 'Content-Type':'application/json' },
        body:JSON.stringify({mode:form.dataset.mode, value})
      });
      if (token !== generation) return;
      const data = await response.json().catch(() => null);
      if (token !== generation) return;
      if (order && response.status === 404 && data?.error === 'order_not_found') {
        present('missing','Order not found','Check the full order ID. Only purchases made after February 7, 2025 are available.');
        return;
      }
      if (response.status === 400 && data?.error === 'invalid_input') {
        message(form, order ? 'Check the order ID on your Google Play receipt.' : 'Check the spelling and length of your registered email.', true);
        input.focus();
        return;
      }
      if (response.status === 504) {
        present('failure','Check timed out','The service took too long to respond. Please try again.');
        return;
      }
      if (!response.ok) {
        const reason = response.status === 429 ? 'Too many requests. Wait a moment before trying again.' :
          response.status === 403 ? 'The service declined this request. Please contact support if this continues.' :
          'The service is unavailable right now. Try again later.';
        present('failure','Couldn’t complete the check',reason);
        return;
      }
      if (order) readOrder(data,value);
      else readAccount(data,value);
    } catch (err) {
      if (token === generation) present('failure',controller.signal.aborted ? 'Check timed out' : 'Couldn’t verify',
        controller.signal.aborted ? 'The service took longer than 10 seconds to respond. Please try again.' :
        'No valid result was received. Check your connection and try again.');
    } finally {
      clearTimeout(timeout);
      if (token === generation) {pending = null;busy(form,false)}
    }
  }

  forms.forEach((form,i) => {
    const input = $('input',form), button = $('.submit',form);
    button.dataset.idle = $('span',button).textContent;
    form.addEventListener('submit',lookup);
    input.addEventListener('input',()=>{stop();update(form)});
    $('.clear',form).onclick = () => {
      stop();
      input.value = '';
      update(form);
      input.focus();
    };
    $('.paste',form).onclick = async () => {
      const token = generation;
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (token !== generation || mode !== i) return;
        if (!text || text.length > input.maxLength) throw new Error('Clipboard unavailable');
        input.value = text;
        update(form);
      } catch {
        if (token === generation) message(form,'Paste into the field directly using your device’s paste option.');
      }
      if (token === generation) input.focus();
    };
    update(form);
  });
  window.addEventListener('pagehide', () => {
    stop();
    resetResult();
    forms.forEach((f,i)=>{ f.reset(); update(f); byMode(i).hidden = i !== mode });
  });
})();

