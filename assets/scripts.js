// Initialises Material Design Components
// See: https://github.com/material-components/material-components-web#javascript
Array.from(document.getElementsByClassName('mdc-text-field')).forEach(mdc.textField.MDCTextField.attachTo);
Array.from(document.getElementsByClassName('mdc-checkbox')).forEach((checkboxEl) => {
  checkboxEl.checkbox = mdc.checkbox.MDCCheckbox.attachTo(checkboxEl);
});
Array.from(document.getElementsByClassName('mdc-form-field')).forEach((formFieldEl) => {
  const formField = mdc.formField.MDCFormField.attachTo(formFieldEl);
  const checkboxEl = formFieldEl.querySelector('.mdc-checkbox');
  if (checkboxEl) {
    formField.input = checkboxEl.checkbox;
  }
});
Array.from(document.getElementsByClassName('mdc-button')).forEach(mdc.ripple.MDCRipple.attachTo);

const AUDIO_ROOT = '/assets/audio';
const INTROS = {
  random: ['morning-1', 'morning-2', 'afternoon-1', 'afternoon-2', 'night-1', 'night-2'],
  morning: ['morning-1', 'morning-2'],
  afternoon: ['afternoon-1', 'afternoon-2'],
  night: ['night-1', 'night-2'],
};
const EMPTY = ['empty-1', 'empty-2', 'empty-3'];
const PLANT_LIST_START = ['plant-list-start-1', 'plant-list-start-2', 'plant-list-start-3'];
const RANDOM = ['random-1', 'random-2', 'random-3', 'random-4', 'random-5', 'random-6'];
const CALLER_START = ['caller-start-1', 'caller-start-2', 'caller-start-3'];
const CALLER_END = ['caller-end-1', 'caller-end-2', 'caller-end-3', 'caller-end-4', 'caller-end-5', 'caller-end-6'];

const playButton = document.getElementById('play-button');
const stopButton = document.getElementById('stop-button');
const advancedOptionsToggle = document.getElementById('advanced-options-toggle');
const advancedOptionsWrapper = document.getElementById('advanced-options-wrapper');
const advancedOptionsIcon = document.getElementById('advanced-options-icon');
const timeOfDaySelect = document.getElementById('time-of-day');
const includeCallerCheckbox = document.getElementById('include-caller');
const bufferingStatus = document.getElementById('buffering-status');

const bufferCache = new Map();
const encodedCache = new Map();
const OUTRO_URL = `${AUDIO_ROOT}/outro-full.m4a`;
let audioCtx = null;
let sources = [];
let playGeneration = 0;
let unusedRandom = RANDOM.slice();
let unusedRandomIntros = INTROS.random.slice();
let bufferingTimer = null;

function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function shuffle(items) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function selectedPlants() {
  return Array.from(document.querySelectorAll('input[name="plant"]:checked')).map((input) => input.value);
}

function preselectPlants() {
  if (selectedPlants().length > 0) {
    return;
  }

  const inputs = Array.from(document.querySelectorAll('input[name="plant"]'));
  shuffle(inputs).slice(0, 3).forEach((input) => {
    input.checked = true;
    const checkboxEl = input.closest('.mdc-checkbox');
    if (checkboxEl?.checkbox) {
      checkboxEl.checkbox.checked = true;
    }
  });
}

function clipUrl(path) {
  return `${AUDIO_ROOT}/${path}.m4a`;
}

function pickUnused(pool, items) {
  if (pool.length === 0) {
    pool.push(...items);
  }

  const index = Math.floor(Math.random() * pool.length);
  return pool.splice(index, 1)[0];
}

function selectedIntro() {
  const timeOfDay = timeOfDaySelect.value;
  if (timeOfDay === 'random') {
    return pickUnused(unusedRandomIntros, INTROS.random);
  }
  return pick(INTROS[timeOfDay] || INTROS.random);
}

function pickUnusedRandom() {
  return pickUnused(unusedRandom, RANDOM);
}

function appendCallerClips(urls) {
  if (!includeCallerCheckbox.checked) {
    return;
  }

  urls.push(clipUrl(`caller-start/${pick(CALLER_START)}`));
  urls.push(clipUrl('pretend-caller'));
  urls.push(clipUrl(`caller-end/${pick(CALLER_END)}`));
}

function buildSequence() {
  const plants = selectedPlants();
  const urls = [clipUrl(`intros/${selectedIntro()}`)];

  if (plants.length === 0) {
    urls.push(clipUrl(`empty/${pick(EMPTY)}`));
    appendCallerClips(urls);
    urls.push(clipUrl('outro-full'));
    return urls;
  }

  urls.push(clipUrl(`plant-list-start/${pick(PLANT_LIST_START)}`));
  shuffle(plants).forEach((plant) => urls.push(clipUrl(`plant_names/${plant}`)));
  urls.push(clipUrl('plant-list-end'));
  urls.push(clipUrl(`random/${pickUnusedRandom()}`));
  appendCallerClips(urls);
  urls.push(clipUrl('outro-full'));
  return urls;
}

function ensureAudioContext() {
  if (!audioCtx) {
    audioCtx = new AudioContext();
  }
  return audioCtx;
}

async function fetchEncoded(url) {
  if (encodedCache.has(url)) {
    return encodedCache.get(url);
  }

  const pending = (async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load ${url}`);
    }
    return response.arrayBuffer();
  })();

  encodedCache.set(url, pending);
  try {
    const data = await pending;
    encodedCache.set(url, data);
    return data;
  } catch (error) {
    encodedCache.delete(url);
    throw error;
  }
}

async function loadBuffer(url) {
  if (bufferCache.has(url)) {
    return bufferCache.get(url);
  }

  const pending = (async () => {
    const data = await fetchEncoded(url);
    return ensureAudioContext().decodeAudioData(data.slice(0));
  })();

  bufferCache.set(url, pending);
  try {
    const buffer = await pending;
    bufferCache.set(url, buffer);
    return buffer;
  } catch (error) {
    bufferCache.delete(url);
    throw error;
  }
}

function preloadOutro() {
  loadBuffer(OUTRO_URL).catch(() => {
    fetchEncoded(OUTRO_URL).catch((error) => {
      console.error(error);
    });
  });
}

function stopSources() {
  sources.forEach((source) => {
    source.onended = null;
    try {
      source.stop();
    } catch (error) {
      // Already stopped or never started.
    }
    source.disconnect();
  });
  sources = [];
}

function setPlaying(isPlaying) {
  playButton.disabled = isPlaying;
  stopButton.disabled = !isPlaying;
}

function hideBuffering() {
  if (bufferingTimer !== null) {
    clearTimeout(bufferingTimer);
    bufferingTimer = null;
  }
  bufferingStatus.hidden = true;
}

function scheduleBuffering(generation) {
  hideBuffering();
  bufferingTimer = setTimeout(() => {
    bufferingTimer = null;
    if (generation === playGeneration) {
      bufferingStatus.hidden = false;
    }
  }, 1000);
}

async function playSequence() {
  const generation = ++playGeneration;
  stopSources();
  setPlaying(true);
  scheduleBuffering(generation);

  try {
    await ensureAudioContext().resume();

    const urls = buildSequence();
    const buffers = await Promise.all(urls.map(loadBuffer));
    if (generation !== playGeneration) {
      return;
    }

    let startAt = audioCtx.currentTime;
    sources = buffers.map((buffer) => {
      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(audioCtx.destination);
      source.start(startAt);
      startAt += buffer.duration;
      return source;
    });
    hideBuffering();

    sources[sources.length - 1].onended = () => {
      if (generation === playGeneration) {
        sources = [];
        setPlaying(false);
      }
    };
  } catch (error) {
    if (generation === playGeneration) {
      stopSources();
      setPlaying(false);
      hideBuffering();
    }
    console.error(error);
  }
}

function stopPlayback() {
  playGeneration += 1;
  stopSources();
  setPlaying(false);
  hideBuffering();
}

advancedOptionsToggle.addEventListener('click', () => {
  advancedOptionsWrapper.hidden = !advancedOptionsWrapper.hidden;
  advancedOptionsIcon.textContent = advancedOptionsWrapper.hidden ? '►' : '▼';
});

playButton.addEventListener('click', playSequence);
stopButton.addEventListener('click', stopPlayback);
preselectPlants();
preloadOutro();
