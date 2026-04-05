function normalizeText(value) {
  return String(value || "").trim().toLowerCase();
}

function pickRuleMatch({ fileName, extension, aiResult, rules, globalMinConfidence }) {
  const safeExtension = normalizeText(extension);
  const predictedType = normalizeText(aiResult && aiResult.predictedType);
  const tags = Array.isArray(aiResult && aiResult.tags) ? aiResult.tags.map(normalizeText) : [];
  const reason = normalizeText(aiResult && aiResult.reason);
  const confidence = Number.isFinite(aiResult && aiResult.confidence) ? aiResult.confidence : 0;
  const orderedRules = [...rules].filter((rule) => rule.enabled).sort((left, right) => right.priority - left.priority);
  let bestMatch = null;

  for (const rule of orderedRules) {
    if (rule.allowedExtensions.length > 0 && !rule.allowedExtensions.includes(safeExtension)) {
      continue;
    }

    if (confidence < Math.max(globalMinConfidence, rule.minConfidence)) {
      continue;
    }

    let score = 0;
    const normalizedTarget = normalizeText(rule.targetFolder);
    const normalizedId = normalizeText(rule.id);
    const normalizedName = normalizeText(rule.name);

    if (predictedType && [normalizedTarget, normalizedId, normalizedName].includes(predictedType)) {
      score += 6;
    }

    for (const hint of rule.promptHints) {
      const normalizedHint = normalizeText(hint);
      if (normalizedHint && (reason.includes(normalizedHint) || tags.includes(normalizedHint))) {
        score += 3;
      }
    }

    for (const keyword of rule.keywords) {
      const normalizedKeyword = normalizeText(keyword);
      if (!normalizedKeyword) {
        continue;
      }

      if (normalizeText(fileName).includes(normalizedKeyword)) {
        score += 2;
      }

      if (reason.includes(normalizedKeyword) || tags.includes(normalizedKeyword)) {
        score += 2;
      }
    }

    if (!bestMatch || score > bestMatch.score || (score === bestMatch.score && rule.priority > bestMatch.rule.priority)) {
      bestMatch = { score, rule };
    }
  }

  if (!bestMatch || bestMatch.score <= 0) {
    return null;
  }

  return {
    rule: bestMatch.rule,
    matchedBy: bestMatch.score >= 6 ? "predicted-type" : "keyword-hint",
    score: bestMatch.score
  };
}

module.exports = {
  pickRuleMatch
};
