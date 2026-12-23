const optimizers = {
  mcmc: {name:'MCMC', hint:'Tests random moves and can explore around corners.'},
  gd: {name:'Gradient descent', hint:'Slides doors along their walls and rejects steps that raise the score.'},
  adam: {name:'Adam', hint:'Uses momentum to adapt each door’s step along its wall.'},
};

export function optimizerName(method) {
  return optimizers[method]?.name ?? optimizers.mcmc.name;
}

// Give each decade equal space; the numeric field holds the exact value.
const logarithmic = new Set(['temperature','learning_rate','difference_step']);
export function fromSlider(key,value) {
  return logarithmic.has(key) ? Number((10**value).toPrecision(4)) : value;
}

export function toSlider(key,value) {
  return logarithmic.has(key) ? Math.log10(value) : value;
}

export function lastTrial({method='mcmc',iterations,temperature,cooling,sigma,decay,learning_rate}) {
  const factor = decay**(iterations-1);
  if (method !== 'mcmc') return {learning_rate:learning_rate*factor};
  return {temperature:temperature*cooling**(iterations-1), sigma:sigma*factor};
}

export function compact(value) {
  return value > 0 && value < .0001 ? value.toExponential(2) : String(Number(value.toPrecision(4)));
}

export function setupTuning(form, onChange) {
  const storageKey = 'flowportals.settings';
  const doc = form.ownerDocument;
  const $ = id => doc.getElementById(id);
  const method = form.elements.namedItem('method');
  const fields = [...form.querySelectorAll('input[type=number][name]')];
  const groups = form.querySelectorAll('[data-search]');
  const ranges = [...form.querySelectorAll('[data-input]')];
  try {
    const stored = JSON.parse(doc.defaultView.localStorage.getItem(storageKey));
    if (Object.hasOwn(optimizers,stored?.method)) method.value = stored.method;
    for (const field of fields) {
      if (typeof stored?.[field.name] !== 'number') continue;
      field.value = stored[field.name];
      if (!field.validity.valid) field.value = field.defaultValue;
    }
  } catch { /* Storage is optional. */ }

  // Remember both sets of controls, but send only the selected method's
  // settings to the engine, playback and CSV export.
  function read(includeInactive=false) {
    const options = {method:method.value};
    for (const field of fields) {
      if (includeInactive || !field.disabled) options[field.name] = field.valueAsNumber;
    }
    return options;
  }

  function preview() {
    const mcmc = method.value === 'mcmc';
    const hint = optimizers[method.value].hint;
    if ($('method-hint').textContent !== hint) $('method-hint').textContent = hint;
    for (const group of groups) {
      group.hidden = group.dataset.search !== (mcmc ? 'mcmc' : 'gradient');
      for (const input of group.querySelectorAll('input')) input.disabled = group.hidden;
    }
    for (const range of ranges) {
      const key = range.dataset.input, field = $(key);
      if (field.disabled || !field.validity.valid) continue;
      range.value = toSlider(key,field.valueAsNumber);
      range.setAttribute('aria-valuetext',field.value);
      range.style.setProperty('--percent', `${100*(range.value-range.min)/(range.max-range.min)}%`);
    }
    const opts = read();
    const trips = opts.samples-1;
    $('trip-count').textContent = $('samples').validity.valid ? `· ${trips} trip${trips === 1 ? '' : 's'}` : '';
    $('size-hint').textContent = mcmc && $('sigma').validity.valid ? `Move scale: ${compact(opts.sigma*100)}% of the plan’s longer side.` : '';
    $('schedule').hidden = !fields.every(field => field.disabled || field.validity.valid);
    if ($('schedule').hidden) return;
    const last = lastTrial(opts);
    if (mcmc) $('temp-preview').value = `${compact(opts.temperature)} → ${compact(last.temperature)}`;
    const key = mcmc ? 'sigma' : 'learning_rate';
    $('size-label').textContent = mcmc ? 'Step size' : 'Learning rate';
    $('size-preview').value = `${compact(opts[key])} → ${compact(last[key])}`;
  }

  preview();
  let previous = read(true);
  function commit() {
    if (!form.checkValidity()) return;
    const opts = read(true);
    if (Object.keys(opts).every(key => Object.is(opts[key],previous[key]))) return;
    try { doc.defaultView.localStorage.setItem(storageKey,JSON.stringify(opts)); } catch { /* Use session values. */ }
    const resample = opts.seed !== previous.seed || opts.samples !== previous.samples;
    previous = opts;
    onChange(resample);
  }

  form.addEventListener('input',e => {
    const key = e.target.dataset.input;
    if (key) $(key).value = fromSlider(key,e.target.valueAsNumber);
    preview();
  });
  form.addEventListener('change',commit);
  form.addEventListener('submit',commit);
  form.addEventListener('invalid', e => {
    if (e.target.closest('details')) $('advanced').open = true;
  }, true);
  $('defaults').onclick = () => { form.reset(); preview(); commit(); };
  return read;
}
