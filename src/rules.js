// Shared by the service worker and the options page.

// Parses the rules text (one regular expression per line, blank lines and lines starting with "#" are ignored)
// and returns the valid rules along with the errors found, so that a single invalid rule does not break the rest.
function parseRules(text) {
  let rules = [];
  let errors = [];

  (text || "").split("\n").forEach((line, index) => {
    let rule = line.trim();
    if (!rule || rule.startsWith("#")) {
      return;
    }

    try {
      rules.push(new RegExp(rule, "i"));
    } catch (error) {
      errors.push({ line: index + 1, rule, message: error.message });
    }
  });

  return { rules, errors };
}
