importScripts("rules.js");

// Why a tab is locked, stored per tab in `chrome.storage.session`:
// - "manual": the user locked it from the toolbar, it stays locked until the user unlocks it.
// - "auto": it was locked because it is pinned or matches a rule, this gets re-evaluated on every page load.
const LOCK_MANUAL = "manual";
const LOCK_AUTO = "auto";

const colorSchemeKey = "colorScheme";
const hintShownKey = "firstLockHintShown";

chrome.runtime.onInstalled.addListener(() => {
  // Previous versions stored the tabs' state here and never cleaned it up.
  chrome.storage.local.clear();
});

chrome.action.onClicked.addListener((tab) => {
  toggle(tab).catch(console.error);
});

chrome.runtime.onMessage.addListener((request, sender) => {
  switch (request.message) {
    case "init":
      // Prerendered pages send "init" once they get activated.
      if (sender.tab && sender.documentLifecycle !== "prerender") {
        init(sender.tab, sender.url || sender.tab.url, request.data).catch(console.error);
      }

      break;
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.pinned) {
    lockPinnedTab(tab).catch(console.error);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(getTabKey(tabId));
});

function getTabKey(tabId) {
  return `tab_${tabId}`;
}

function getIconPath(isLocked, colorScheme) {
  let name = `${isLocked ? "locked" : "unlocked"}-${colorScheme === "dark" ? "dark" : "light"}`;

  return {
    16: `/images/${name}-16.png`,
    32: `/images/${name}-32.png`,
  };
}

async function getOptions() {
  let { options = {} } = await chrome.storage.sync.get("options");

  return {
    showTabIcon: options.showTabIcon === undefined ? true : !!options.showTabIcon,
    autoLockPinnedTabs: options.autoLockPinnedTabs === undefined ? true : !!options.autoLockPinnedTabs,
    rulesEnable: parseRules(options.rulesEnable).rules,
    rulesDisable: parseRules(options.rulesDisable).rules,
  };
}

async function toggle(tab) {
  let key = getTabKey(tab.id);
  let [{ [key]: lock }, options] = await Promise.all([chrome.storage.session.get(key), getOptions()]);

  await setLock(tab, lock ? null : LOCK_MANUAL, options);
}

async function lockPinnedTab(tab) {
  let key = getTabKey(tab.id);
  let [{ [key]: lock }, options] = await Promise.all([chrome.storage.session.get(key), getOptions()]);

  if (!lock && options.autoLockPinnedTabs) {
    await setLock(tab, LOCK_AUTO, options);
  }
}

async function init(tab, url, data) {
  let key = getTabKey(tab.id);
  let [{ [key]: storedLock, [colorSchemeKey]: storedColorScheme }, options] = await Promise.all([
    chrome.storage.session.get([key, colorSchemeKey]),
    getOptions(),
  ]);

  // We will be able to do this declaratively in manifest.json once `icon_variants` ships in stable:
  // https://crbug.com/893175
  if (storedColorScheme !== data.colorScheme) {
    await chrome.storage.session.set({ [colorSchemeKey]: data.colorScheme });
    await chrome.action.setIcon({ path: getIconPath(false, data.colorScheme) });
  }

  let lock = null;
  if (storedLock === LOCK_MANUAL) {
    lock = LOCK_MANUAL;
  } else if (tab.pinned && options.autoLockPinnedTabs) {
    lock = LOCK_AUTO;
  } else if (!options.rulesDisable.some((rule) => rule.test(url)) && options.rulesEnable.some((rule) => rule.test(url))) {
    lock = LOCK_AUTO;
  }

  // The page, the stored state and the icon can disagree after a navigation (the content script starts unlocked and
  // the tab's icon gets reset, while pages restored from the back/forward cache keep their previous state).
  if (lock || storedLock || data.isLocked) {
    await setLock(tab, lock, options);
  }
}

async function setLock(tab, lock, options) {
  let key = getTabKey(tab.id);
  let isLocked = !!lock;

  try {
    await chrome.tabs.sendMessage(tab.id, {
      message: "setIsLocked",
      data: {
        isLocked: isLocked,
        showTabIcon: options.showTabIcon,
      },
    });
  } catch (error) {
    // The content script is not running in this tab (e.g. chrome:// pages, the Chrome Web Store, or tabs which
    // have not been reloaded since the extension was installed or updated), so the tab cannot be locked.
    return;
  }

  if (isLocked) {
    await chrome.storage.session.set({ [key]: lock });
  } else {
    await chrome.storage.session.remove(key);
  }

  let { [colorSchemeKey]: colorScheme } = await chrome.storage.session.get(colorSchemeKey);

  try {
    await chrome.action.setIcon({ tabId: tab.id, path: getIconPath(isLocked, colorScheme) });

    // Locked tabs are kept out of Memory Saver, since a discarded tab loses the interaction which arms the lock.
    if (tab.autoDiscardable !== !isLocked) {
      await chrome.tabs.update(tab.id, { autoDiscardable: !isLocked });
    }
  } catch (error) {
    // The tab was closed in the meantime.
    await chrome.storage.session.remove(key);
    return;
  }

  if (isLocked) {
    await showFirstLockHint(tab);
  }
}

// Chrome only asks for confirmation before closing a tab which the user has interacted with, so the first time
// a tab gets locked we explain this in a popup hanging from the extension's icon.
async function showFirstLockHint(tab) {
  // `chrome.action.openPopup` is only generally available since Chrome 127.
  if (!tab.active || !chrome.action.openPopup) {
    return;
  }

  let { [hintShownKey]: hintShown } = await chrome.storage.sync.get(hintShownKey);
  if (hintShown) {
    return;
  }

  try {
    // The popup is only set while opening it, otherwise clicking the icon would open it instead of toggling the lock.
    await chrome.action.setPopup({ tabId: tab.id, popup: "/src/hint.html" });
    await chrome.action.openPopup({ windowId: tab.windowId });
    await chrome.storage.sync.set({ [hintShownKey]: true });
  } catch (error) {
    // The popup could not be opened (e.g. the window is not focused), so we will try again the next time.
  } finally {
    await chrome.action.setPopup({ tabId: tab.id, popup: "" }).catch(() => {});
  }
}
