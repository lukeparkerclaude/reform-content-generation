const { createCanvas } = require("canvas");
const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");

const REFORM_BLUE = "#12b5cb";

function renderSlide(text, slideNum, totalSlides, isTitle) {
  const canvas = createCanvas(1080, 1080);
  const ctx = canvas.getContext("2d");

  // Background gradient (simulated with two rects)
  const grad = ctx.createLinearGradient(0, 0, 0, 1080);
  grad.addColorStop(0, "#0a1f3d");
  grad.addColorStop(1, "#061428");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1080);

  // Accent line top
  ctx.fillStyle = REFORM_BLUE;
  ctx.fillRect(0, 0, 1080, 6);

  // Slide dots
  const dotY = 1040;
  const dotGap = 22;
  const totalDotW = totalSlides * dotGap;
  const dotStartX = (1080 - totalDotW) / 2;
  for (let i = 0; i < totalSlides; i++) {
    ctx.beginPath();
    ctx.arc(dotStartX + i * dotGap + 5, dotY, 5, 0, Math.PI * 2);
    ctx.fillStyle = i === slideNum ? "#ffffff" : "rgba(255,255,255,0.2)";
    ctx.fill();
  }

  // Page number
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  ctx.font = "600 24px sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`${slideNum + 1}/${totalSlides}`, 1045, 1045);

  // Reform UK branding
  ctx.fillStyle = REFORM_BLUE;
  ctx.font = "800 22px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("REFORM UK", 35, 1045);

  // ALL CAPS text
  const displayText = text.toUpperCase();

  // Auto-size text to fill available area
  const padX = 70;
  const padTop = 60;
  const padBottom = 100;
  const maxW = 1080 - padX * 2;
  const maxH = 1080 - padTop - padBottom;
  const fontWeight = isTitle ? "900" : "800";

  let bestSize = 48;
  let bestLines = [];
  let bestLineH = 0;

  for (let size = isTitle ? 130 : 100; size >= 32; size -= 2) {
    const font = `${fontWeight} ${size}px sans-serif`;
    ctx.font = font;
    const lines = wrapText(ctx, displayText, maxW);
    const lineH = size * 1.2;
    const totalH = lines.length * lineH;
    if (totalH <= maxH) {
      bestSize = size;
      bestLines = lines;
      bestLineH = lineH;
      break;
    }
  }

  // Draw text
  const totalTextH = bestLines.length * bestLineH;
  const startY = padTop + (maxH - totalTextH) / 2 + bestSize * 0.85;
  ctx.fillStyle = "#ffffff";
  ctx.font = `${fontWeight} ${bestSize}px sans-serif`;
  ctx.textAlign = "left";
  bestLines.forEach((line, i) => {
    ctx.fillText(line, padX, startY + i * bestLineH);
  });

  return canvas.toBuffer("image/png");
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(" ");
  const lines = [];
  let currentLine = "";
  for (const word of words) {
    const test = currentLine ? currentLine + " " + word : word;
    if (ctx.measureText(test).width > maxWidth && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = test;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

// Generate slides and save as ZIP
async function generateSlideZip(slideTexts, outputPath) {
  const zip = new JSZip();
  const total = slideTexts.length;

  slideTexts.forEach((text, i) => {
    const isTitle = i === 0;
    const buffer = renderSlide(text, i, total, isTitle);
    zip.file(`reform-slide-${i + 1}.png`, buffer);
  });

  const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });
  fs.writeFileSync(outputPath, zipBuffer);
  return outputPath;
}

// Generate slides and return individual buffers (for dashboard previews)
function generateSlideBuffers(slideTexts) {
  return slideTexts.map((text, i) => {
    const isTitle = i === 0;
    return renderSlide(text, i, slideTexts.length, isTitle);
  });
}

module.exports = { renderSlide, generateSlideZip, generateSlideBuffers };
