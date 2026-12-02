(function () {
  const rulesFields = ["rules-enable", "rules-disable"];

  let statusTimeout = null;

  function restoreOptions() {
    chrome.storage.sync.get("options", ({ options = {} }) => {
      document.getElementById("show-tab-icon").checked = options.showTabIcon === undefined ? true : !!options.showTabIcon;
      document.getElementById("auto-lock-pinned-tabs").checked = options.autoLockPinnedTabs === undefined ? true : !!options.autoLockPinnedTabs;
      document.getElementById("rules-enable").value = options.rulesEnable || "";
      document.getElementById("rules-disable").value = options.rulesDisable || "";
    });
  }

  function saveOptions() {
    if (!validateRules()) {
      showStatus("Fix the invalid rules before saving.", false);
      return;
    }

    let showTabIcon = !!document.getElementById("show-tab-icon").checked;
    let autoLockPinnedTabs = !!document.getElementById("auto-lock-pinned-tabs").checked;
    let rulesEnable = document.getElementById("rules-enable").value;
    let rulesDisable = document.getElementById("rules-disable").value;

    chrome.storage.sync.set({ options: {
      showTabIcon,
      autoLockPinnedTabs,
      rulesEnable,
      rulesDisable
    }}, () => {
      if (chrome.runtime.lastError) {
        showStatus(`Options could not be saved: ${chrome.runtime.lastError.message}`, false);
      } else {
        showStatus("Options saved.", true);
      }
    });
  }

  function validateRules() {
    let isValid = true;

    for (let id of rulesFields) {
      let fieldElement = document.getElementById(id);
      let errorsElement = document.getElementById(`${id}-errors`);
      let { errors } = parseRules(fieldElement.value);

      fieldElement.classList.toggle("invalid", errors.length > 0);
      errorsElement.replaceChildren(
        ...errors.map((error) => {
          let errorElement = document.createElement("li");
          errorElement.textContent = `Line ${error.line}: ${error.message}`;
          return errorElement;
        })
      );

      isValid = isValid && errors.length === 0;
    }

    return isValid;
  }

  function showStatus(text, isSuccess) {
    let statusElement = document.getElementById("status");
    statusElement.textContent = text;
    statusElement.className = isSuccess ? "success" : "error";

    clearTimeout(statusTimeout);
    if (isSuccess) {
      statusTimeout = setTimeout(() => {
        statusElement.textContent = "";
      }, 3000);
    }
  }

  document.addEventListener("DOMContentLoaded", restoreOptions);
  document.getElementById("save").addEventListener("click", saveOptions);
})();
