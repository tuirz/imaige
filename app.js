import { removeBackground } from "https://esm.sh/@imgly/background-removal@1.5.5?bundle";

const fileInput = document.getElementById("fileInput");
const processBtn = document.getElementById("processBtn");
const clearBtn = document.getElementById("clearBtn");
const hardenMaskToggle = document.getElementById("hardenMask");
const presetSelect = document.getElementById("presetSelect");
const modelSelect = document.getElementById("modelSelect");
const backgroundSelect = document.getElementById("backgroundSelect");
const alphaBoostInput = document.getElementById("alphaBoost");
const alphaBoostValue = document.getElementById("alphaBoostValue");
const alphaThresholdInput = document.getElementById("alphaThreshold");
const alphaThresholdValue = document.getElementById("alphaThresholdValue");
const edgeGrowInput = document.getElementById("edgeGrow");
const edgeGrowValue = document.getElementById("edgeGrowValue");
const statusEl = document.getElementById("status");
const gallery = document.getElementById("gallery");

let items = [];
let isProcessing = false;

const presets = {
  default: {
    label: "Standard",
    model: "isnet_fp16",
    alphaBoost: 1.6,
    threshold: 120,
    edgeGrow: 1,
    harden: false,
  },
  textile: {
    label: "Produit textile",
    model: "contrast",
    alphaBoost: 1.6,
    threshold: 140,
    edgeGrow: 1,
    harden: true,
  },
};

const setStatus = (message) => {
  statusEl.textContent = message;
};

const updateButtons = () => {
  const hasItems = items.length > 0;
  const allDone = hasItems && items.every((item) => item.state === "done");
  processBtn.disabled = !hasItems || isProcessing || allDone;
  clearBtn.disabled = !hasItems || isProcessing;
  fileInput.disabled = isProcessing;
};

const revokeItemUrls = (item) => {
  if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
  if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
};

const addFiles = (fileList) => {
  const files = Array.from(fileList).filter((file) => file.type.startsWith("image/"));

  if (!files.length) {
    setStatus("Aucune image valide.");
    return;
  }

  files.forEach((file) => {
    items.push({
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      file,
      name: file.name,
      originalUrl: URL.createObjectURL(file),
      outputUrl: "",
      outputBlob: null,
      state: "ready",
      error: null,
    });
  });

  setStatus(`${items.length} image(s) chargee(s).`);
  updateButtons();
  render();
};

const createThumb = (imageUrl, altText, placeholderText, isOutput) => {
  const wrapper = document.createElement("div");
  wrapper.className = `thumb${isOutput ? " output" : ""}`;

  if (imageUrl) {
    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = altText;
    wrapper.appendChild(img);
  } else {
    const placeholder = document.createElement("div");
    placeholder.className = "placeholder";
    placeholder.textContent = placeholderText;
    wrapper.appendChild(placeholder);
  }

  return wrapper;
};

const render = () => {
  gallery.textContent = "";

  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = `card ${item.state}`;

    const original = createThumb(item.originalUrl, `Original ${item.name}`, "Original", false);

    let outputText = "En attente";
    if (item.state === "processing") outputText = "Traitement...";
    if (item.state === "error") outputText = "Erreur";
    if (item.state === "done") outputText = "Pret";

    const output = createThumb(item.outputUrl, `Resultat ${item.name}`, outputText, true);

    const meta = document.createElement("div");
    meta.className = "meta";

    const name = document.createElement("div");
    name.className = "name";
    name.textContent = item.name;

    const actions = document.createElement("div");
    actions.className = "actions";

    if (item.state === "done" && item.outputUrl) {
      const download = document.createElement("a");
      const baseName = item.name.replace(/\.[^.]+$/, "");
      download.href = item.outputUrl;
      download.download = `${baseName}-detoure.png`;
      download.textContent = "Telecharger";
      actions.appendChild(download);
    }

    meta.appendChild(name);
    if (actions.children.length) meta.appendChild(actions);

    card.appendChild(original);
    card.appendChild(output);
    card.appendChild(meta);
    gallery.appendChild(card);
  });
};

const boostAlpha = (alpha, boost, gamma) => {
  const boosted = Math.min(255, alpha * boost);
  const curved = Math.pow(boosted / 255, gamma);
  return Math.round(curved * 255);
};

const applySoftThreshold = (alpha, threshold, softness) => {
  const low = threshold - softness;
  const high = threshold + softness;
  if (alpha <= low) return 0;
  if (alpha >= high) return 255;
  const t = (alpha - low) / (high - low);
  return Math.round(t * 255);
};

const dilate = (src, width, height, radius) => {
  const dst = new Uint8ClampedArray(src.length);
  const w = width;
  const h = height;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let max = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const ny = Math.min(h - 1, Math.max(0, y + dy));
        const row = ny * w;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = Math.min(w - 1, Math.max(0, x + dx));
          const value = src[row + nx];
          if (value > max) max = value;
        }
      }
      dst[y * w + x] = max;
    }
  }
  return dst;
};

const erode = (src, width, height, radius) => {
  const dst = new Uint8ClampedArray(src.length);
  const w = width;
  const h = height;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let min = 255;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const ny = Math.min(h - 1, Math.max(0, y + dy));
        const row = ny * w;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = Math.min(w - 1, Math.max(0, x + dx));
          const value = src[row + nx];
          if (value < min) min = value;
        }
      }
      dst[y * w + x] = min;
    }
  }
  return dst;
};

const fillHoles = (mask, width, height) => {
  const length = width * height;
  const visited = new Uint8Array(length);
  const stack = [];

  const pushIfBackground = (idx) => {
    if (mask[idx] === 0 && visited[idx] === 0) {
      visited[idx] = 1;
      stack.push(idx);
    }
  };

  for (let x = 0; x < width; x += 1) {
    pushIfBackground(x);
    pushIfBackground((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    pushIfBackground(y * width);
    pushIfBackground(y * width + (width - 1));
  }

  while (stack.length) {
    const idx = stack.pop();
    const x = idx % width;
    const y = (idx / width) | 0;

    if (x > 0) pushIfBackground(idx - 1);
    if (x < width - 1) pushIfBackground(idx + 1);
    if (y > 0) pushIfBackground(idx - width);
    if (y < height - 1) pushIfBackground(idx + width);
  }

  const filled = new Uint8ClampedArray(length);
  for (let i = 0; i < length; i += 1) {
    const isHole = mask[i] === 0 && visited[i] === 0;
    filled[i] = mask[i] === 255 || isHole ? 255 : 0;
  }
  return filled;
};

const refineMask = (maskData, width, height, options) => {
  const count = width * height;
  let alpha = new Uint8ClampedArray(count);
  const boost = options.alphaBoost ?? 1;
  const gamma = options.alphaGamma ?? 0.7;

  for (let i = 0; i < count; i += 1) {
    alpha[i] = boostAlpha(maskData[i * 4 + 3], boost, gamma);
  }

  const edgeGrow = options.edgeGrow ?? 0;
  if (edgeGrow > 0) {
    alpha = erode(dilate(alpha, width, height, edgeGrow), width, height, edgeGrow);
  }

  const threshold = options.threshold ?? 120;
  const softness = options.softness ?? 30;
  const harden = options.hardenMask ?? false;
  for (let i = 0; i < count; i += 1) {
    alpha[i] = harden ? (alpha[i] >= threshold ? 255 : 0) : applySoftThreshold(alpha[i], threshold, softness);
  }

  if (options.fillHoles) {
    let solid = new Uint8ClampedArray(count);
    for (let i = 0; i < count; i += 1) {
      solid[i] = alpha[i] >= threshold ? 255 : 0;
    }
    solid = fillHoles(solid, width, height);
    for (let i = 0; i < count; i += 1) {
      alpha[i] = Math.max(alpha[i], solid[i]);
    }
  }

  return alpha;
};

const computeOtsuThreshold = (histogram, total) => {
  let sum = 0;
  for (let i = 0; i < 256; i += 1) {
    sum += i * histogram[i];
  }

  let sumB = 0;
  let weightB = 0;
  let maxVariance = 0;
  let threshold = 0;

  for (let i = 0; i < 256; i += 1) {
    weightB += histogram[i];
    if (weightB === 0) continue;
    const weightF = total - weightB;
    if (weightF === 0) break;

    sumB += i * histogram[i];
    const meanB = sumB / weightB;
    const meanF = (sum - sumB) / weightF;
    const variance = weightB * weightF * (meanB - meanF) * (meanB - meanF);

    if (variance > maxVariance) {
      maxVariance = variance;
      threshold = i;
    }
  }

  return threshold;
};

const getImageDataFromFile = async (file) => {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { imageData, width: canvas.width, height: canvas.height };
};

const composeWithBackground = (originalImage, alphaMask, background = "white") => {
  const { width, height, data } = originalImage;
  const output = new ImageData(width, height);

  for (let i = 0; i < alphaMask.length; i += 1) {
    const alpha = alphaMask[i];
    const blend = alpha / 255;
    const idx = i * 4;
    if (background === "transparent") {
      output.data[idx] = data[idx];
      output.data[idx + 1] = data[idx + 1];
      output.data[idx + 2] = data[idx + 2];
      output.data[idx + 3] = alpha;
    } else {
      output.data[idx] = Math.round(data[idx] * blend + 255 * (1 - blend));
      output.data[idx + 1] = Math.round(data[idx + 1] * blend + 255 * (1 - blend));
      output.data[idx + 2] = Math.round(data[idx + 2] * blend + 255 * (1 - blend));
      output.data[idx + 3] = 255;
    }
  }

  return output;
};

const imageDataToBlob = (imageData) =>
  new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    canvas.width = imageData.width;
    canvas.height = imageData.height;
    const ctx = canvas.getContext("2d");
    ctx.putImageData(imageData, 0, 0);
    canvas.toBlob((result) => resolve(result), "image/png");
  });

const createContrastMask = (imageData, options = {}) => {
  const { width, height, data } = imageData;
  const total = width * height;
  const luminance = new Uint8ClampedArray(total);
  const histogram = new Uint32Array(256);

  for (let i = 0; i < total; i += 1) {
    const idx = i * 4;
    const lum = Math.round(0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2]);
    luminance[i] = lum;
    histogram[lum] += 1;
  }

  const otsu = computeOtsuThreshold(histogram, total);
  const bias = options.contrastBias ?? 0;
  const threshold = Math.min(255, Math.max(0, otsu + bias));

  const border = Math.max(1, Math.round(Math.min(width, height) * 0.05));
  let borderSum = 0;
  let borderCount = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x < border || x >= width - border || y < border || y >= height - border) {
        borderSum += luminance[y * width + x];
        borderCount += 1;
      }
    }
  }
  const borderAvg = borderSum / Math.max(1, borderCount);
  const objectIsDark = borderAvg > threshold;

  let mask = new Uint8ClampedArray(total);
  for (let i = 0; i < total; i += 1) {
    const isForeground = objectIsDark ? luminance[i] <= threshold : luminance[i] >= threshold;
    mask[i] = isForeground ? 255 : 0;
  }

  const edgeGrow = options.edgeGrow ?? 0;
  if (edgeGrow > 0) {
    mask = erode(dilate(mask, width, height, edgeGrow), width, height, edgeGrow);
  }

  if (options.fillHoles ?? true) {
    mask = fillHoles(mask, width, height);
  }

  return mask;
};

const processContrast = async (file, options = {}) => {
  const { imageData } = await getImageDataFromFile(file);
  const alphaMask = createContrastMask(imageData, options);
  const outputImage = composeWithBackground(imageData, alphaMask, options.background ?? "white");
  return imageDataToBlob(outputImage);
};

const composeWithMask = async (originalFile, cutoutBlob, options = {}) => {
  const [originalBitmap, cutoutBitmap] = await Promise.all([
    createImageBitmap(originalFile),
    createImageBitmap(cutoutBlob),
  ]);

  const width = cutoutBitmap.width;
  const height = cutoutBitmap.height;

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = width;
  maskCanvas.height = height;
  const maskCtx = maskCanvas.getContext("2d");
  maskCtx.drawImage(cutoutBitmap, 0, 0, width, height);
  const maskImage = maskCtx.getImageData(0, 0, width, height);
  const maskData = maskImage.data;

  const originalCanvas = document.createElement("canvas");
  originalCanvas.width = width;
  originalCanvas.height = height;
  const originalCtx = originalCanvas.getContext("2d");
  originalCtx.drawImage(originalBitmap, 0, 0, width, height);
  const originalImage = originalCtx.getImageData(0, 0, width, height);
  const alphaMask = refineMask(maskData, width, height, options);
  const background = options.background ?? "white";
  const outputImage = composeWithBackground(originalImage, alphaMask, background);

  const outputCanvas = document.createElement("canvas");
  outputCanvas.width = width;
  outputCanvas.height = height;
  const outputCtx = outputCanvas.getContext("2d");
  outputCtx.putImageData(outputImage, 0, 0);

  return new Promise((resolve) => {
    outputCanvas.toBlob((result) => resolve(result), "image/png");
  });
};

const processAll = async () => {
  if (!items.length || isProcessing) return;

  isProcessing = true;
  updateButtons();

  let processed = 0;
  setStatus(`Traitement 0/${items.length}...`);

  for (const item of items) {
    if (item.state === "done") {
      processed += 1;
      continue;
    }

    item.state = "processing";
    render();

    try {
      const model = modelSelect?.value || "isnet_fp16";
      let resultBlob;
      const background = backgroundSelect?.value || "white";

      if (model === "contrast") {
        const bias = alphaThresholdInput ? Number(alphaThresholdInput.value) - 120 : 0;
        resultBlob = await processContrast(item.file, {
          contrastBias: bias,
          edgeGrow: edgeGrowInput ? Number(edgeGrowInput.value) : 1,
          fillHoles: true,
          background,
        });
      } else {
        const transparent = await removeBackground(item.file, {
          model,
          output: {
            format: "image/png",
            quality: 1,
            type: "foreground",
          },
        });
        resultBlob = await composeWithMask(item.file, transparent, {
          hardenMask: hardenMaskToggle?.checked,
          alphaBoost: alphaBoostInput ? Number(alphaBoostInput.value) : 1,
          threshold: alphaThresholdInput ? Number(alphaThresholdInput.value) : 120,
          edgeGrow: edgeGrowInput ? Number(edgeGrowInput.value) : 0,
          softness: hardenMaskToggle?.checked ? 0 : 30,
          alphaGamma: 0.7,
          fillHoles: true,
          background,
        });
      }
      if (!resultBlob) {
        throw new Error("Echec de conversion.");
      }
      item.outputBlob = resultBlob;
      item.outputUrl = URL.createObjectURL(resultBlob);
      item.state = "done";
    } catch (error) {
      item.state = "error";
      item.error = error;
    }

    processed += 1;
    setStatus(`Traitement ${processed}/${items.length}...`);
    render();
  }

  setStatus("Termine.");
  isProcessing = false;
  updateButtons();
};

fileInput.addEventListener("change", (event) => {
  addFiles(event.target.files);
  event.target.value = "";
});

processBtn.addEventListener("click", processAll);

clearBtn.addEventListener("click", () => {
  items.forEach(revokeItemUrls);
  items = [];
  setStatus("");
  render();
  updateButtons();
});

const updateAlphaBoostValue = () => {
  if (!alphaBoostInput || !alphaBoostValue) return;
  const value = Number(alphaBoostInput.value || 1).toFixed(1);
  alphaBoostValue.textContent = `${value}x`;
};

const updateAlphaThresholdValue = () => {
  if (!alphaThresholdInput || !alphaThresholdValue) return;
  alphaThresholdValue.textContent = `${Number(alphaThresholdInput.value || 0)}`;
};

const updateEdgeGrowValue = () => {
  if (!edgeGrowInput || !edgeGrowValue) return;
  edgeGrowValue.textContent = `${Number(edgeGrowInput.value || 0)}px`;
};

if (alphaBoostInput) {
  alphaBoostInput.addEventListener("input", updateAlphaBoostValue);
  updateAlphaBoostValue();
}

if (alphaThresholdInput) {
  alphaThresholdInput.addEventListener("input", updateAlphaThresholdValue);
  updateAlphaThresholdValue();
}

if (edgeGrowInput) {
  edgeGrowInput.addEventListener("input", updateEdgeGrowValue);
  updateEdgeGrowValue();
}

const applyPreset = (presetKey) => {
  const preset = presets[presetKey] || presets.default;
  if (modelSelect) modelSelect.value = preset.model;
  if (alphaBoostInput) alphaBoostInput.value = String(preset.alphaBoost);
  if (alphaThresholdInput) alphaThresholdInput.value = String(preset.threshold);
  if (edgeGrowInput) edgeGrowInput.value = String(preset.edgeGrow);
  if (hardenMaskToggle) hardenMaskToggle.checked = preset.harden;
  updateAlphaBoostValue();
  updateAlphaThresholdValue();
  updateEdgeGrowValue();
};

if (presetSelect) {
  presetSelect.addEventListener("change", (event) => {
    applyPreset(event.target.value);
  });
  applyPreset(presetSelect.value);
}

updateButtons();
