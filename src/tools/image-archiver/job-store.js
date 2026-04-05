const fs = require("fs");
const path = require("path");
const { ensureDirectory } = require("./file-utils");

function getJobPath(config, jobId) {
  return path.join(config.jobsDir, `${jobId}.json`);
}

function saveJob(config, job) {
  ensureDirectory(config.jobsDir);
  fs.writeFileSync(getJobPath(config, job.id), `${JSON.stringify(job, null, 2)}\n`, "utf8");
  return job;
}

function loadJob(config, jobId) {
  const filePath = getJobPath(config, jobId);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function appendLog(config, event) {
  ensureDirectory(config.logDir);
  const logPath = path.join(config.logDir, `image-archiver-${new Date().toISOString().slice(0, 10)}.jsonl`);
  fs.appendFileSync(logPath, `${JSON.stringify(event)}\n`, "utf8");
}

function loadRecentLogs(config, limit = 100) {
  ensureDirectory(config.logDir);
  const entries = fs.readdirSync(config.logDir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl')).map((entry) => path.join(config.logDir, entry.name)).sort().reverse();
  const events = [];

  for (const filePath of entries) {
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/u).filter(Boolean).reverse();
    for (const line of lines) {
      try {
        events.push(JSON.parse(line));
      } catch (error) {
        events.push({ type: 'log-parse-error', message: error.message, raw: line });
      }
      if (events.length >= limit) {
        return events;
      }
    }
  }

  return events;
}

module.exports = {
  appendLog,
  loadJob,
  loadRecentLogs,
  saveJob
};
