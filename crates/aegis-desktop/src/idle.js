// 0: non sospendere. 1: si può anche scaricare. 2: ha testo non inviato, quindi solo pausa.
(()=>{
if (document.readyState!=='complete' ||
    document.fullscreenElement || document.pictureInPictureElement ||
    [...document.querySelectorAll('audio,video')].some(m=>
      (!m.paused && !m.ended) || m.srcObject?.active) ||
    document.querySelector('iframe[allow*="microphone"],iframe[allow*="camera"]'))
  return 0;
const changed = e => e.type==='hidden' ? false
  : e.type==='checkbox' || e.type==='radio' ? e.checked!==e.defaultChecked
  : e.value!==e.defaultValue;
return [...document.querySelectorAll('input,textarea')].some(changed) ||
  document.querySelector('[contenteditable]:not([contenteditable="false"])') ? 2 : 1;
                })()
