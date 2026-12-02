(function () {
  const titlePrefix = "🔒‎ ";
  const minLoadTimeMillis = 500;

  let loadedTime = Date.now();
  let isLocked = false;
  let titleObserver = null;

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.message) {
      case "setIsLocked":
        setIsLocked(request.data.isLocked);

        // Some pages like Google Meet change their title on load, which can result in visual
        // weirdness if we also try to change it too early, so we wait a bit to avoid this.
        if (Date.now() - loadedTime < minLoadTimeMillis) {
          setTimeout(() => {
            setTitle(request.data.showTabIcon);
          }, minLoadTimeMillis);
        } else {
          setTitle(request.data.showTabIcon);
        }

        break;
    }

    sendResponse();
  });

  if (document.prerendering) {
    document.addEventListener("prerenderingchange", init, { once: true });
  } else {
    init();
  }

  // Apply option changes right away instead of on the next page load.
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "sync" && changes.options && !document.prerendering) {
      init();
    }
  });

  // Pages restored from the back/forward cache keep their previous state, which might be stale by now.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      init();
    }
  });

  function init() {
    try {
      chrome.runtime
        .sendMessage({
          message: "init",
          data: {
            colorScheme: window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light",
            isLocked: isLocked,
          },
        })
        .catch(() => {});
    } catch (error) {
      // The extension was reloaded or updated, this content script is orphaned until the page gets reloaded.
    }
  }

  function setIsLocked(value) {
    if (isLocked === value) {
      return;
    }

    isLocked = value;

    if (isLocked) {
      window.addEventListener("beforeunload", onBeforeUnload, true);
    } else {
      window.removeEventListener("beforeunload", onBeforeUnload, true);
    }
  }

  function onBeforeUnload(event) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    event.returnValue = "[LockTab] Are you sure you want to exit?";
    return event.returnValue;
  }

  function prependTitlePrefix() {
    // `document.title` strips the trailing whitespace, so when the page's title is empty we get the prefix without it.
    if (!document.title.startsWith(titlePrefix.trimEnd())) {
      document.title = titlePrefix + document.title.replace(titlePrefix, "");
    }
  }

  function setTitle(showTabIcon) {
    if (isLocked && showTabIcon) {
      prependTitlePrefix();

      // We observe <head> instead of <title> because some pages replace the <title> element (or add it later).
      if (!titleObserver && document.head && typeof MutationObserver !== "undefined") {
        titleObserver = new MutationObserver(prependTitlePrefix);

        titleObserver.observe(document.head, {
          subtree: true,
          childList: true,
          characterData: true,
        });
      }
    } else {
      // Disconnect first so that the observer does not put the prefix back.
      if (titleObserver) {
        titleObserver.disconnect();
        titleObserver = null;
      }

      if (document.title.includes(titlePrefix)) {
        document.title = document.title.replace(titlePrefix, "");
      } else if (document.title.trim() === titlePrefix.trim()) {
        document.title = "";
      }
    }
  }
})();
