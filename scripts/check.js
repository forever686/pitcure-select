const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const ignoredDirectories = new Set(["node_modules", ".git", "data"]);
const targetExtensions = new Set([".js"]);
const filesToCheck = [];

function collectFiles(currentDir) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);

    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) {
        collectFiles(fullPath);
      }
      continue;
    }

    if (targetExtensions.has(path.extname(entry.name))) {
      filesToCheck.push(fullPath);
    }
  }
}

collectFiles(rootDir);

for (const filePath of filesToCheck) {
  const result = spawnSync(process.execPath, ["--check", filePath], {
    stdio: "inherit"
  });

  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

console.log(`Checked ${filesToCheck.length} JavaScript files.`);
