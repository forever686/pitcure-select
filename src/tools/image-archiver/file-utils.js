const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

function ensureDirectory(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function sanitizeFileName(input) {
  const normalized = String(input || "file")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return normalized || `file-${randomUUID()}`;
}

function formatTimestamp(date = new Date()) {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const seconds = String(date.getSeconds()).padStart(2, "0");
  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

function createUniqueDestination(sourceName, destinationDir, renameStrategy = "timestamp-original") {
  ensureDirectory(destinationDir);
  const extension = path.extname(sourceName).toLowerCase();
  const originalBaseName = path.basename(sourceName, extension);
  const safeBaseName = sanitizeFileName(originalBaseName);
  const initialBaseName = renameStrategy === "original" ? safeBaseName : `${formatTimestamp()}-${safeBaseName}`;
  let candidatePath = path.join(destinationDir, `${initialBaseName}${extension}`);
  let counter = 1;

  while (fs.existsSync(candidatePath)) {
    candidatePath = path.join(destinationDir, `${initialBaseName}-${counter}${extension}`);
    counter += 1;
  }

  return candidatePath;
}

function parseDataUrl(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/u.exec(String(dataUrl || ""));
  if (!match) {
    throw new Error("Invalid data URL payload.");
  }

  return {
    mimeType: match[1],
    buffer: Buffer.from(match[2], "base64")
  };
}

function writeTempAsset(file, tempDir, jobId) {
  ensureDirectory(tempDir);
  const safeName = sanitizeFileName(path.basename(file.name, path.extname(file.name))) + path.extname(file.name).toLowerCase();
  const assetDir = path.join(tempDir, jobId);
  ensureDirectory(assetDir);
  const destinationPath = createUniqueDestination(safeName, assetDir, "original");
  const parsed = parseDataUrl(file.dataUrl);
  fs.writeFileSync(destinationPath, parsed.buffer);
  return destinationPath;
}

function copyOrMoveFile(sourcePath, destinationPath, mode = "copy") {
  ensureDirectory(path.dirname(destinationPath));

  if (mode === "move") {
    fs.renameSync(sourcePath, destinationPath);
    return destinationPath;
  }

  fs.copyFileSync(sourcePath, destinationPath);
  return destinationPath;
}

module.exports = {
  copyOrMoveFile,
  createUniqueDestination,
  ensureDirectory,
  formatTimestamp,
  parseDataUrl,
  sanitizeFileName,
  writeTempAsset
};
