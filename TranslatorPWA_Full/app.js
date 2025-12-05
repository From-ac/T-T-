import { pipeline } from 'https://cdn.jsdelivr.net/npm/@xenova/transformers/dist/transformers.min.js';

const fileInput = document.getElementById('fileInput');
const dropzone = document.getElementById('dropzone');
const fileList = document.getElementById('fileList');
const translateBtn = document.getElementById('translateBtn');
const messages = document.getElementById('messages');
const prompt = document.getElementById('prompt');
const sourceLang = document.getElementById('sourceLang');
const targetLang = document.getElementById('targetLang');
const useTransformers = document.getElementById('useTransformers');
const useOnlineFallback = document.getElementById('useOnlineFallback');
const modelStatus = document.getElementById('modelStatus');

const video = document.getElementById('video');
const cameraPreview = document.getElementById('cameraPreview');
const liveText = document.getElementById('liveText');
const toggleCamera = document.getElementById('toggleCamera');
let mediaStream = null;
let cameraEnabled = false;
let ocrWorker = null;
let translatorPipeline = null;

dropzone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', handleFiles);
dropzone.addEventListener('dragover', (e)=>{ e.preventDefault(); dropzone.classList.add('over'); });
dropzone.addEventListener('dragleave', ()=>{ dropzone.classList.remove('over'); });
dropzone.addEventListener('drop', (e)=>{ e.preventDefault(); dropzone.classList.remove('over'); handleDrop(e); });

translateBtn.addEventListener('click', () => { processAll(); });
toggleCamera.addEventListener('click', toggleCameraStream);
document.getElementById('clearChat').addEventListener('click', ()=>{ messages.innerHTML=''; });

async function initOCR() {
  if (ocrWorker) return ocrWorker;
  ocrWorker = Tesseract.createWorker({ logger: m => { /*console.log(m)*/ } });
  await ocrWorker.load();
  await ocrWorker.loadLanguage('eng+jpn');
  await ocrWorker.initialize('eng+jpn');
  return ocrWorker;
}

async function tryInitTranslator() {
  if (!useTransformers.checked) return null;
  if (translatorPipeline) return translatorPipeline;
  modelStatus.textContent = 'モデルを初期化中...（重い場合があります）';
  try {
    translatorPipeline = await pipeline('translation', 'Xenova/opus-mt-en-ja');
    modelStatus.textContent = 'モデル準備完了 (off-line).';
    return translatorPipeline;
  } catch (e) {
    console.warn('transformers init error', e);
    modelStatus.textContent = 'モデル初期化に失敗。オンラインAPIにフォールバックできます。';
    translatorPipeline = null;
    return null;
  }
}

function handleDrop(e) {
  const items = Array.from(e.dataTransfer.files);
  addFiles(items);
}

function handleFiles(e) {
  const files = e.target.files ? Array.from(e.target.files) : Array.from(e);
  addFiles(files);
}

function addFiles(files) {
  for (const f of files) {
    const div = document.createElement('div');
    div.textContent = f.name;
    div.dataset.name = f.name;
    div.dataset.size = f.size;
    fileList.appendChild(div);
    div.file = f;
  }
}

async function processAll() {
  const nodes = Array.from(fileList.children);
  if (nodes.length === 0) {
    appendMessage('注意', 'ファイルが選択されていません。画像やPDFを追加してください。');
    return;
  }

  await initOCR();
  await tryInitTranslator();

  for (const node of nodes) {
    const file = node.file;
    if (!file) continue;
    if (file.type === 'application/pdf' || file.name.endsWith('.pdf')) {
      await processPDF(file);
    } else if (file.type.startsWith('image/') || /\.(jpg|jpeg|png|gif)$/.test(file.name.toLowerCase())) {
      await processImageFile(file);
    } else {
      appendMessage('Unsupported', file.name + ' は未対応フォーマットです');
    }
  }
  appendMessage('完了', '全ファイルの処理が完了しました。');
}

async function processImageFile(file) {
  appendMessage('処理中', file.name);
  const img = await fileToImage(file);
  const cg = await imageToCanvas(img);
  const ocrRes = await ocrRecognize(cg);
  appendMessage('OCR', ocrRes);
  const translated = await translateText(ocrRes);
  appendMessage('翻訳', translated);
}

async function processPDF(file) {
  appendMessage('処理中(PDF)', file.name);
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({data: arrayBuffer});
  const pdf = await loadingTask.promise;
  appendMessage('PDF', `ページ数: ${pdf.numPages}`);
  for (let i=1;i<=pdf.numPages;i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({scale: 2.0});
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d');
    await page.render({canvasContext: ctx, viewport: viewport}).promise;
    const ocrRes = await ocrRecognize(canvas);
    appendMessage(`OCR (page ${i})`, ocrRes);
    const translated = await translateText(ocrRes);
    appendMessage(`翻訳 (page ${i})`, translated);
  }
}

async function ocrRecognize(canvas) {
  await initOCR();
  const { data: { text } } = await ocrWorker.recognize(canvas);
  return text.trim();
}

function fileToImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = reject;
    img.src = url;
  });
}

async function imageToCanvas(img) {
  const maxW = 1600;
  const scale = Math.min(1, maxW / img.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(img.width * scale);
  canvas.height = Math.floor(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function translateText(text) {
  if (!text || !text.trim()) return '[空のテキスト]';
  if (useTransformers.checked) {
    const p = await tryInitTranslator();
    if (p) {
      try {
        const res = await p(text);
        if (Array.isArray(res)) return res.map(r=>r.translation_text || r.text || r).join('\n');
        if (res.translation_text) return res.translation_text;
        return String(res);
      } catch (e) {
        console.warn('transformers translate error', e);
      }
    }
  }

  if (useOnlineFallback.checked) {
    try {
      const res = await fetch('https://libretranslate.de/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          q: text,
          source: sourceLang.value==='auto' ? 'auto' : sourceLang.value,
          target: targetLang.value,
          format: 'text'
        })
      });
      if (res.ok) {
        const js = await res.json();
        return js.translatedText || JSON.stringify(js);
      } else {
        return '[オンライン翻訳エラー ' + res.status + ']';
      }
    } catch (e) {
      console.warn('online translate failed', e);
      return '[翻訳失敗] オンラインAPIに接続できません。';
    }
  }

  return '[翻訳不可] モデルなし';
}

function appendMessage(title, text) {
  const el = document.createElement('div');
  el.className = 'message';
  el.innerHTML = `<div class="meta">${title}</div><div class="body">${escapeHtml(text)}</div>`;
  messages.appendChild(el);
  messages.scrollTop = messages.scrollHeight;
}

function escapeHtml(s) {
  return (s||'').replace(/[&<>"]/g, (c)=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));
}

async function toggleCameraStream() {
  if (!cameraEnabled) {
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}, audio:false});
      video.srcObject = mediaStream;
      cameraEnabled = true;
      toggleCamera.textContent = 'カメラ停止';
      runCameraOCRLoop();
    } catch (e) {
      alert('カメラアクセスが許可されていません: ' + e.message);
    }
  } else {
    if (mediaStream) { mediaStream.getTracks().forEach(t=>t.stop()); }
    video.srcObject = null;
    cameraEnabled = false;
    toggleCamera.textContent = 'カメラ翻訳';
  }
}

let cameraLoopRunning = false;
async function runCameraOCRLoop() {
  if (cameraLoopRunning) return;
  cameraLoopRunning = true;
  await initOCR();
  await tryInitTranslator();
  const cv = cameraPreview;
  const ctx = cv.getContext('2d');
  cv.width = video.videoWidth || 640;
  cv.height = video.videoHeight || 480;
  while (cameraEnabled) {
    try {
      if (video.readyState >= 2) {
        cv.width = video.videoWidth;
        cv.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, cv.width, cv.height);
        const small = document.createElement('canvas');
        const scale = Math.min(0.6, 800 / cv.width);
        small.width = Math.floor(cv.width * scale);
        small.height = Math.floor(cv.height * scale);
        small.getContext('2d').drawImage(cv, 0, 0, small.width, small.height);
        const text = await ocrWorker.recognize(small).then(r=>r.data.text).catch(()=>'');
        const cleaned = (text||'').trim();
        if (cleaned) {
          liveText.textContent = cleaned;
          const translated = await translateText(cleaned);
          appendMessage('カメラOCR', cleaned);
          appendMessage('カメラ翻訳', translated);
        }
      }
    } catch (e) {
      console.warn('camera loop err', e);
    }
    await new Promise(r=>setTimeout(r, 1200));
  }
  cameraLoopRunning = false;
}

window.addEventListener('load', ()=>{
  if (window.pdfjsLib && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.8.162/pdf.worker.min.js';
  }
});
