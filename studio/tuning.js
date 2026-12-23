// Temperature spans four orders of magnitude. Give each decade equal space
// on the slider; the numeric field always holds the exact optimizer value.
export function fromSlider(key,value) {
  return key === 'temperature' ? Number((10**value).toPrecision(4)) : value;
}

export function toSlider(key,value) {
  return key === 'temperature' ? Math.log10(value) : value;
}

export function lastTrial({iterations,temperature,cooling,sigma,decay}) {
  return {temperature:temperature*cooling**(iterations-1), sigma:sigma*decay**(iterations-1)};
}

export function compact(value) {
  return value > 0 && value < .0001 ? value.toExponential(2) : String(Number(value.toPrecision(4)));
}

export function setupTuning(form, read, onChange) {
  const storageKey = 'flowportals.settings';
  const $ = id => document.getElementById(id);
  const fields = [...form.querySelectorAll('input[name]')];
  const ranges = [...form.querySelectorAll('[data-input]')];
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    for (const field of fields) {
      if (typeof stored?.[field.name] !== 'number') continue;
      field.value = stored[field.name];
      if (!field.validity.valid) field.value = field.defaultValue;
    }
  } catch { /* Storage is optional. */ }

  function preview() {
    for (const range of ranges) {
      const key = range.dataset.input, field = $(key);
      if (!field.validity.valid) continue;
      range.value = toSlider(key,field.valueAsNumber);
      range.setAttribute('aria-valuetext',field.value);
      range.style.setProperty('--percent', `${100*(range.value-range.min)/(range.max-range.min)}%`);
    }
    const opts = read();
    const trips = opts.samples-1;
    $('trip-count').textContent = $('samples').validity.valid ? `· ${trips} trip${trips === 1 ? '' : 's'}` : '';
    $('size-hint').textContent = $('sigma').validity.valid ? `Move scale: ${compact(opts.sigma*100)}% of the plan’s longer side.` : '';
    $('schedule').hidden = !fields.every(field => field.validity.valid);
    if ($('schedule').hidden) return;
    const last = lastTrial(opts);
    $('temp-preview').value = `${compact(opts.temperature)} → ${compact(last.temperature)}`;
    $('size-preview').value = `${compact(opts.sigma)} → ${compact(last.sigma)}`;
  }

  let previous = read();
  function commit() {
    if (!form.checkValidity()) return;
    const opts = read();
    if (fields.every(field => opts[field.name] === previous[field.name])) return;
    try { localStorage.setItem(storageKey,JSON.stringify(opts)); } catch { /* Use session values. */ }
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
  preview();
}
