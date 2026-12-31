(() => {
  "use strict";

  const TOTAL_FRAMES = 134;
  const CHAPTERS = [
    { startFrame: 1, endFrame: 12, label: "Waiting" },
    { startFrame: 13, endFrame: 24, label: "First Hug" },
    { startFrame: 25, endFrame: 45, label: "Family" },
    { startFrame: 46, endFrame: 67, label: "Playtime" },
    { startFrame: 68, endFrame: 134, label: "Forever Love" },
  ];

  const COLLECTION_IMAGES = {
    "best-sellers": "https://ae01.alicdn.com/kf/Hc6d29335b9b64f3e8277e1cd7be01912A.jpg",
    "rose-teddy-bears": "https://ae01.alicdn.com/kf/S39800e96e6f0423e94eb5b45d7e949ab1.jpg",
    "rose-bouquets": "https://ae01.alicdn.com/kf/Sa5a4d5c092fb4582bd9f3b668ea6784dd.png",
    "giant-teddy-bears": "https://ae01.alicdn.com/kf/Sd16c2ffdf2ed47d5a5ae4dd6652cab1b0.jpg",
    "birthday-gifts": "https://ae01.alicdn.com/kf/H8702333ddf964defb04f01840e4633a4n.jpg",
    "anniversary-gifts": "https://ae01.alicdn.com/kf/S307f9172eda14dd3a7f20b1adef72ce5z.png",
    "christmas-gifts": "https://ae01.alicdn.com/kf/S5b97109035a149bf8149266a6d6a05e5c.jpg",
    "valentines-gifts": "https://ae01.alicdn.com/kf/S59322c84de52448caa416cc7b651d27fp.jpg",
    "luxury-teddy-bears": "https://ae01.alicdn.com/kf/Se201188162464ab2ab17878e3512f421I.jpg",
    "personalized-gifts": "https://ae01.alicdn.com/kf/S46d02ffbdce44feea6fd27d784a990fdx.jpg",
  };

  function frameSrc(n) {
    const clamped = Math.max(1, Math.min(TOTAL_FRAMES, n));
    return `assets/story/frame-${String(clamped).padStart(3, "0")}.jpg`;
  }

  function initScrollStory() {
    const track = document.getElementById("storyScrollTrack");
    const canvas = document.getElementById("storyCanvas");
    if (!track || !canvas) return;

    const ctx = canvas.getContext("2d");
    const chapters = [...document.querySelectorAll(".story-chapter")];
    const stepBtns = [...document.querySelectorAll(".story-step-btn")];
    const frameCache = new Array(TOTAL_FRAMES + 1);
    let currentFrame = 1;
    let activeChapterIndex = 0;

    function drawImageCover(img, alpha = 1) {
      if (!img || !img.complete || !img.naturalWidth) return;
      const cw = canvas.width;
      const ch = canvas.height;
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      const scale = Math.max(cw / iw, ch / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = (cw - dw) * 0.5;
      const dy = (ch - dh) * 0.5;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      if (alpha >= 0.99) ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
    }

    function resizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      const nearest = findNearestLoadedFrame(Math.round(renderedFrame));
      if (nearest) drawImageCover(nearest, 1);
    }

    function findNearestLoadedFrame(target) {
      if (frameCache[target]?.complete && frameCache[target].naturalWidth) return frameCache[target];
      for (let offset = 1; offset < TOTAL_FRAMES; offset++) {
        const up = target + offset;
        const down = target - offset;
        if (up <= TOTAL_FRAMES && frameCache[up]?.complete && frameCache[up].naturalWidth) return frameCache[up];
        if (down >= 1 && frameCache[down]?.complete && frameCache[down].naturalWidth) return frameCache[down];
      }
      return null;
    }

    function preloadFrame(n, highPriority = false) {
      if (n < 1 || n > TOTAL_FRAMES || frameCache[n]) return;
      const img = new Image();
      img.decoding = "async";
      if (highPriority && "fetchPriority" in img) img.fetchPriority = "high";
      img.src = frameSrc(n);
      img.addEventListener("load", () => {
        if (Math.abs(n - Math.round(renderedFrame)) <= 2) {
          renderInterpolatedFrame();
        }
      });
      frameCache[n] = img;
    }

    // Phase 1: Load only Frame 1 + key chapter frames immediately so product & collection images load fast
    preloadFrame(1, true);
    [13, 25, 46, 68, 95, 120, 134].forEach((n) => preloadFrame(n, false));

    // Phase 2: Defer remaining frames until after page load using idle callbacks (even frames first, then odd)
    const scheduleIdle = window.requestIdleCallback
      ? (fn) => window.requestIdleCallback(fn, { timeout: 1200 })
      : (fn) => window.setTimeout(fn, 180);

    const deferredQueue = [];
    for (let i = 2; i <= TOTAL_FRAMES; i += 2) deferredQueue.push(i);
    for (let i = 3; i <= TOTAL_FRAMES; i += 2) deferredQueue.push(i);

    let queueIdx = 0;
    function preloadNextBatch() {
      let loaded = 0;
      while (queueIdx < deferredQueue.length && loaded < 3) {
        const idx = deferredQueue[queueIdx++];
        if (!frameCache[idx]) {
          preloadFrame(idx, false);
          loaded++;
        }
      }
      if (queueIdx < deferredQueue.length) {
        scheduleIdle(preloadNextBatch);
      }
    }

    if (document.readyState === "complete") {
      scheduleIdle(preloadNextBatch);
    } else {
      window.addEventListener("load", () => scheduleIdle(preloadNextBatch), { once: true });
    }

    function setChapter(index) {
      if (index === activeChapterIndex) return;
      activeChapterIndex = index;
      chapters.forEach((el, i) => el.classList.toggle("is-active", i === index));
      stepBtns.forEach((btn, i) => btn.classList.toggle("is-active", i === index));
    }

    let targetFloatFrame = 1;
    let renderedFrame = 1;
    let animRaf = null;

    function renderInterpolatedFrame() {
      const baseIdx = Math.max(1, Math.min(TOTAL_FRAMES, Math.floor(renderedFrame)));
      const nextIdx = Math.min(TOTAL_FRAMES, baseIdx + 1);
      const frac = renderedFrame - baseIdx;

      const baseImg = findNearestLoadedFrame(baseIdx);
      if (baseImg) drawImageCover(baseImg, 1);

      if (frac > 0.04 && nextIdx !== baseIdx) {
        const nextImg = frameCache[nextIdx];
        if (nextImg?.complete && nextImg.naturalWidth) {
          drawImageCover(nextImg, Math.min(1, frac));
        }
      }
    }

    function tickAnimation() {
      const diff = targetFloatFrame - renderedFrame;
      if (Math.abs(diff) < 0.03) {
        renderedFrame = targetFloatFrame;
        renderInterpolatedFrame();
        animRaf = null;
        return;
      }
      renderedFrame += diff * 0.24;
      renderInterpolatedFrame();
      animRaf = window.requestAnimationFrame(tickAnimation);
    }

    function updateOnScroll() {
      const rect = track.getBoundingClientRect();
      const scrollable = Math.max(1, track.offsetHeight - window.innerHeight);
      const progress = Math.max(0, Math.min(1, -rect.top / scrollable));
      targetFloatFrame = 1 + progress * (TOTAL_FRAMES - 1);
      currentFrame = Math.max(1, Math.min(TOTAL_FRAMES, Math.round(targetFloatFrame)));

      // Eagerly preload immediate neighborhood around current scroll position
      for (let offset = -2; offset <= 4; offset++) {
        preloadFrame(currentFrame + offset, true);
      }

      const chapterIdx = CHAPTERS.findIndex((c) => currentFrame >= c.startFrame && currentFrame <= c.endFrame);
      if (chapterIdx >= 0) setChapter(chapterIdx);

      if (!animRaf) {
        animRaf = window.requestAnimationFrame(tickAnimation);
      }
    }

    window.addEventListener("scroll", updateOnScroll, { passive: true });

    window.addEventListener("resize", resizeCanvas);
    stepBtns.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        const targetRatio = (CHAPTERS[idx].startFrame - 1) / (TOTAL_FRAMES - 1);
        const top = track.offsetTop + targetRatio * (track.offsetHeight - window.innerHeight) + 8;
        window.scrollTo({ top, behavior: "smooth" });
      });
    });

    resizeCanvas();
    updateOnScroll();
  }

  function initCollectionsNavigator() {
    const collections = window.COKITOMI_COLLECTIONS || [];
    let products = window.COKITOMI_PRODUCTS_LIVE || window.COKITOMI_PRODUCTS || [];
    const pillsHost = document.getElementById("collectionNavPills");
    const spotlightImg = document.getElementById("spotlightImage");
    const spotlightBadge = document.getElementById("spotlightBadge");
    const spotlightTitle = document.getElementById("spotlightTitle");
    const spotlightDesc = document.getElementById("spotlightDesc");
    const spotlightMeta = document.getElementById("spotlightMeta");
    const spotlightLink = document.getElementById("spotlightLink");
    const gridHost = document.getElementById("allCollectionsGrid");
    if (!collections.length || !pillsHost || !gridHost) return;

    let selectedId = collections[0].id;
    const resolveImage = (col) => {
      const match = products.find((p) => (p.collections || []).includes(col.id) && p.image);
      return match ? match.image : (COLLECTION_IMAGES[col.id] || col.image);
    };

    function selectCollection(id) {
      const col = collections.find((c) => c.id === id) || collections[0];
      selectedId = col.id;
      const count = products.filter((p) => (p.collections || []).includes(col.id)).length;

      spotlightImg.referrerPolicy = "no-referrer";
      spotlightImg.src = resolveImage(col);
      spotlightImg.alt = col.name;
      spotlightBadge.textContent = "Curated Collection";
      spotlightTitle.textContent = col.name;
      spotlightDesc.textContent = col.description;
      spotlightMeta.textContent = count > 0
        ? `${count} gift${count === 1 ? "" : "s"} available now · PriceGuard verified`
        : "Curated seasonal & gift collection · Ready to explore";
      spotlightLink.href = `shop.html?collection=${encodeURIComponent(col.id)}`;
      spotlightLink.textContent = `Browse ${col.name} →`;

      pillsHost.querySelectorAll(".col-pill").forEach((pill) => {
        pill.classList.toggle("is-active", pill.dataset.collectionId === col.id);
      });
      gridHost.querySelectorAll(".collection-card").forEach((card) => {
        card.classList.toggle("is-selected", card.dataset.collectionId === col.id);
      });
    }

    pillsHost.replaceChildren();
    gridHost.replaceChildren();

    collections.forEach((col, index) => {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = `col-pill${index === 0 ? " is-active" : ""}`;
      pill.dataset.collectionId = col.id;
      pill.textContent = col.name;
      pill.addEventListener("click", () => selectCollection(col.id));
      pillsHost.append(pill);

      const card = document.createElement("article");
      const isExtra = index >= 5;
      card.className = `collection-card${index === 0 ? " is-selected" : ""}${isExtra ? " is-extra-collection" : ""}`;
      if (isExtra) {
        card.hidden = true;
        card.style.setProperty("--reveal-delay", `${(index - 5) * 75}ms`);
      }
      card.dataset.collectionId = col.id;

      const imgWrap = document.createElement("a");
      imgWrap.className = "collection-image";
      imgWrap.href = `shop.html?collection=${encodeURIComponent(col.id)}`;
      const img = document.createElement("img");
      img.referrerPolicy = "no-referrer";
      img.src = resolveImage(col);
      img.alt = col.name;
      img.loading = "lazy";
      imgWrap.append(img);

      const copy = document.createElement("div");
      copy.className = "collection-card-copy";
      const eyebrow = document.createElement("p");
      eyebrow.className = "eyebrow";
      const count = products.filter((p) => (p.collections || []).includes(col.id)).length;
      eyebrow.textContent = count ? `${count} item${count === 1 ? "" : "s"}` : "Collection";
      const h3 = document.createElement("h3");
      const titleLink = document.createElement("a");
      titleLink.href = `shop.html?collection=${encodeURIComponent(col.id)}`;
      titleLink.textContent = col.name;
      h3.append(titleLink);
      const desc = document.createElement("p");
      desc.textContent = col.description;
      const cta = document.createElement("a");
      cta.className = "text-link";
      cta.href = `shop.html?collection=${encodeURIComponent(col.id)}`;
      cta.textContent = "Explore →";
      copy.append(eyebrow, h3, desc, cta);

      card.addEventListener("mouseenter", () => selectCollection(col.id));
      card.append(imgWrap, copy);
      gridHost.append(card);
    });

    selectCollection(selectedId);

    const viewMoreBtn = document.getElementById("viewMoreCollectionsBtn");
    let showingAllCollections = false;
    viewMoreBtn?.addEventListener("click", () => {
      showingAllCollections = !showingAllCollections;
      viewMoreBtn.setAttribute("aria-expanded", String(showingAllCollections));
      const extras = [...gridHost.querySelectorAll(".collection-card.is-extra-collection")];
      if (showingAllCollections) {
        extras.forEach((card) => {
          card.hidden = false;
          card.classList.remove("is-revealed");
        });
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            extras.forEach((card) => card.classList.add("is-revealed"));
          });
        });
        viewMoreBtn.textContent = "Show Fewer Collections ↑";
      } else {
        extras.forEach((card) => {
          card.classList.remove("is-revealed");
          card.hidden = true;
        });
        viewMoreBtn.textContent = "View More Collections (5 more) ↓";
      }
    });

    window.addEventListener("cokitomi:products-updated", (event) => {
      if (Array.isArray(event?.detail?.products)) {
        products = event.detail.products;
        gridHost.querySelectorAll(".collection-card").forEach((card) => {
          const cid = card.dataset.collectionId;
          const colObj = collections.find((c) => c.id === cid);
          const cnt = products.filter((p) => (p.collections || []).includes(cid)).length;
          const eyebrow = card.querySelector(".eyebrow");
          if (eyebrow) eyebrow.textContent = cnt ? `${cnt} item${cnt === 1 ? "" : "s"}` : "Collection";
          const img = card.querySelector(".collection-image img");
          if (img && colObj) img.src = resolveImage(colObj);
        });
        selectCollection(selectedId);

    const viewMoreBtn = document.getElementById("viewMoreCollectionsBtn");
    let showingAllCollections = false;
    viewMoreBtn?.addEventListener("click", () => {
      showingAllCollections = !showingAllCollections;
      viewMoreBtn.setAttribute("aria-expanded", String(showingAllCollections));
      const extras = [...gridHost.querySelectorAll(".collection-card.is-extra-collection")];
      if (showingAllCollections) {
        extras.forEach((card) => {
          card.hidden = false;
          card.classList.remove("is-revealed");
        });
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            extras.forEach((card) => card.classList.add("is-revealed"));
          });
        });
        viewMoreBtn.textContent = "Show Fewer Collections ↑";
      } else {
        extras.forEach((card) => {
          card.classList.remove("is-revealed");
          card.hidden = true;
        });
        viewMoreBtn.textContent = "View More Collections (5 more) ↓";
      }
    });
      }
    });

    // Open collections smoothly when scrolling down into view; close when scrolling back up above it
    const showcase = document.getElementById("collectionsNavigator");
    if (showcase) {
      const updateCollectionOpenState = () => {
        const rect = showcase.getBoundingClientRect();
        const shouldOpen = rect.top < window.innerHeight * 0.82 && rect.bottom > 80;
        showcase.classList.toggle("is-open", shouldOpen);
      };
      window.addEventListener("scroll", updateCollectionOpenState, { passive: true });
      updateCollectionOpenState();
    }
  }

  function initScrollReveals() {
    const reveals = [...document.querySelectorAll("[data-reveal]")];
    if ("IntersectionObserver" in window && reveals.length) {
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }
      }, { threshold: 0.1 });
      reveals.forEach((el) => observer.observe(el));
    } else {
      reveals.forEach((el) => el.classList.add("is-visible"));
    }
  }

  function getHugPointsState() {
    try {
      const raw = JSON.parse(localStorage.getItem("cokitomi_hug_points") || "{}");
      return {
        points: Number.isFinite(Number(raw.points)) ? Number(raw.points) : 0,
        welcomeClaimed: Boolean(raw.welcomeClaimed),
        reminderClaimed: Boolean(raw.reminderClaimed),
        promoOptIn: Boolean(raw.promoOptIn),
      };
    } catch {
      return { points: 0, welcomeClaimed: false, reminderClaimed: false, promoOptIn: false };
    }
  }

  function saveHugPointsState(next) {
    try { localStorage.setItem("cokitomi_hug_points", JSON.stringify(next)); } catch {}
  }

  function refreshRewardsUI() {
    const state = getHugPointsState();
    const valEl = document.getElementById("rewardsBalanceValue");
    const subEl = document.getElementById("rewardsBalanceSub");
    if (valEl) valEl.textContent = `${state.points.toLocaleString()} pts`;
    if (subEl) {
      subEl.textContent = state.points >= 500
        ? "You have enough Hug Points to unlock a reward on your next order!"
        : state.welcomeClaimed
          ? `Earn ${500 - state.points} more pts (about $${Math.ceil((500 - state.points) / 10)} in orders) to unlock your $5 Off Reward.`
          : "Sign in or create an account to claim +100 Welcome Bonus Points.";
    }
    document.querySelectorAll("[data-reward-pts]").forEach((btn) => {
      const req = Number(btn.dataset.rewardPts || 0);
      btn.textContent = state.points >= req ? `Unlocked (${req} pts)` : `Need ${req - state.points} more pts`;
    });
  }

  function initRewardsTiers() {
    document.getElementById("rewardsTiers")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-reward-pts]");
      if (!btn) return;
      const req = Number(btn.dataset.rewardPts || 0);
      const label = btn.dataset.rewardLabel || "Reward";
      const state = getHugPointsState();
      if (state.points >= req) {
        btn.textContent = `${label} Ready at Checkout ✓`;
      } else {
        document.getElementById("openAuthModalBtn")?.click();
      }
    });
    refreshRewardsUI();
  }

  function initWelcomeAuthModal() {
    const backdrop = document.getElementById("welcomeAuthModal");
    const openBtn = document.getElementById("openAuthModalBtn");
    const closeBtn = document.getElementById("closeAuthModalBtn");
    const guestBtn = document.getElementById("continueAsGuestBtn");
    const form = document.getElementById("welcomeAuthForm");
    const msgEl = document.getElementById("welcomeAuthMsg");
    const submitBtn = document.getElementById("welcomeAuthSubmitBtn");
    const optInBox = document.getElementById("authPromoOptIn");
    const tabs = [...document.querySelectorAll("[data-auth-mode]")];
    if (!backdrop || !form) return;

    let mode = "signup";

    function openModal() {
      backdrop.classList.add("is-open");
      backdrop.setAttribute("aria-hidden", "false");
    }

    function closeModal() {
      backdrop.classList.remove("is-open");
      backdrop.setAttribute("aria-hidden", "true");
      try { sessionStorage.setItem("cokitomi_auth_prompted", "1"); } catch {}
    }

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        mode = tab.dataset.authMode === "signin" ? "signin" : "signup";
        tabs.forEach((t) => t.classList.toggle("is-active", t === tab));
        submitBtn.textContent = mode === "signup"
          ? "Create Account & Claim +100 Pts →"
          : "Sign In to My Account →";
        msgEl.textContent = "";
      });
    });

    openBtn?.addEventListener("click", openModal);
    closeBtn?.addEventListener("click", closeModal);
    guestBtn?.addEventListener("click", closeModal);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal();
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("welcomeAuthEmail").value.trim();
      const password = document.getElementById("welcomeAuthPassword").value;
      const promoOptIn = Boolean(optInBox?.checked);
      const sb = window.cokitomiSupabase;

      msgEl.textContent = mode === "signup" ? "Creating your COKITOMI account…" : "Signing you in…";

      if (sb?.auth) {
        const res = mode === "signup"
          ? await sb.auth.signUp({ email, password, options: { data: { promo_notifications: promoOptIn } } })
          : await sb.auth.signInWithPassword({ email, password });
        if (res.error) {
          msgEl.textContent = res.error.message;
          return;
        }
      }

      const pts = getHugPointsState();
      if (!pts.welcomeClaimed) {
        pts.points += 100;
        pts.welcomeClaimed = true;
      }
      pts.promoOptIn = promoOptIn;
      saveHugPointsState(pts);
      refreshRewardsUI();

      msgEl.textContent = mode === "signup"
        ? "Welcome to COKITOMI! +100 Hug Points added to your balance."
        : "Signed in! Your Hug Points & reminders are ready.";
      window.setTimeout(closeModal, 1100);
    });

    // Pop up after the intro finishes for new / signed-out visitors and fresh store refreshes
    async function schedulePostIntroOpen() {
      let alreadySignedIn = false;
      try {
        const { data } = await (window.cokitomiSupabase?.auth?.getSession() || Promise.resolve({ data: {} }));
        alreadySignedIn = Boolean(data?.session?.user);
      } catch {}
      if (alreadySignedIn) return;

      const introEl = document.querySelector(".cokitomi-intro");
      if (!introEl) {
        window.setTimeout(openModal, 450);
        return;
      }
      const observer = new MutationObserver(() => {
        if (!document.body.contains(introEl) || introEl.classList.contains("is-leaving")) {
          observer.disconnect();
          window.setTimeout(openModal, 550);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    }

    void schedulePostIntroOpen();
  }

  function initGiftConcierge() {
    const fab = document.getElementById("conciergeFab");
    const panel = document.getElementById("conciergePanel");
    const closeBtn = document.getElementById("conciergeCloseBtn");
    const messagesHost = document.getElementById("conciergeMessages");
    const form = document.getElementById("conciergeForm");
    const input = document.getElementById("conciergeInput");
    const chips = document.getElementById("conciergeChips");
    const remBox = document.getElementById("conciergeReminderBox");
    const remList = document.getElementById("remSavedList");
    if (!fab || !panel || !messagesHost || !form) return;

    const money = (v) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v || 0));

    function appendMessage(text, isUser = false, recommendation = null) {
      const bubble = document.createElement("div");
      bubble.className = `chat-msg ${isUser ? "is-user" : "is-bot"}`;
      const p = document.createElement("div");
      p.textContent = text;
      bubble.append(p);

      if (Array.isArray(recommendation?.bundles)) {
        const list = document.createElement("div");
        list.className = "chat-bundle-list";
        for (const bundle of recommendation.bundles) {
          const card = document.createElement("div");
          card.className = "chat-bundle-card";
          const head = document.createElement("div");
          head.className = "chat-bundle-head";
          const title = document.createElement("strong");
          title.textContent = bundle.name;
          const price = document.createElement("span");
          price.textContent = money(bundle.total);
          head.append(title, price);

          const itemsText = document.createElement("small");
          itemsText.textContent = bundle.includes;
          const worth = document.createElement("div");
          worth.className = "chat-bundle-worth";
          worth.textContent = bundle.worthIt;

          const addBundleBtn = document.createElement("button");
          addBundleBtn.type = "button";
          addBundleBtn.className = "chat-mini-btn";
          addBundleBtn.textContent = "Select Bundle & Go to Bag →";
          addBundleBtn.addEventListener("click", () => {
            const itemsToAdd = Array.isArray(bundle.items) && bundle.items.length
              ? bundle.items
              : (bundle.productIds || []).map((pid) => ({ id: pid, dbId: pid }));

            try {
              const raw = localStorage.getItem("cokitomi-cart");
              const parsed = raw ? JSON.parse(raw) : [];
              const cart = Array.isArray(parsed) ? [...parsed] : [];
              for (const item of itemsToAdd) {
                const pid = Number(item.id);
                const dbId = Number(item.databaseId || item.dbId || item.id);
                if (!Number.isFinite(pid) || pid <= 0) continue;
                const existing = cart.find((entry) => Number(entry.id) === pid);
                if (existing) {
                  existing.qty = Math.min(20, Number(existing.qty || 1) + 1);
                } else {
                  cart.push({ id: pid, dbId, qty: 1 });
                }
              }
              localStorage.setItem("cokitomi-cart", JSON.stringify(cart));
            } catch {
              for (const item of itemsToAdd) {
                const trigger = document.createElement("button");
                trigger.type = "button";
                trigger.hidden = true;
                trigger.dataset.addToBag = String(item.id);
                document.body.append(trigger);
                trigger.click();
                trigger.remove();
              }
            }

            addBundleBtn.textContent = "Opening Your Bag ✓";
            window.location.href = "cart.html";
          });

          card.append(head, itemsText, worth, addBundleBtn);
          list.append(card);
        }
        bubble.append(list);
      }

      if (recommendation?.product) {
        const prod = recommendation.product;
        const card = document.createElement("div");
        card.className = "chat-rec-card";
        const img = document.createElement("img");
        img.src = prod.image;
        img.alt = prod.name;
        img.referrerPolicy = "no-referrer";
        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = prod.name;
        const price = document.createElement("span");
        price.textContent = money(prod.price);
        const actions = document.createElement("div");
        actions.className = "chat-rec-actions";

        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "chat-mini-btn";
        addBtn.dataset.addToBag = String(prod.id);
        addBtn.textContent = "Add to Bag";

        const viewLink = document.createElement("a");
        viewLink.className = "chat-mini-btn is-ghost";
        viewLink.href = `shop.html?collection=${encodeURIComponent(recommendation.collectionId)}`;
        viewLink.textContent = "Collection →";

        actions.append(addBtn, viewLink);
        info.append(title, price, actions);
        card.append(img, info);
        bubble.append(card);
      }

      messagesHost.append(bubble);
      messagesHost.scrollTop = messagesHost.scrollHeight;
    }

    function getLiveCatalog() {
      const live = window.COKITOMI_PRODUCTS_LIVE;
      if (Array.isArray(live) && live.length) return live;
      const fallback = window.COKITOMI_PRODUCTS;
      return Array.isArray(fallback) ? fallback : [];
    }

    function shortTitle(name, maxLen = 42) {
      const clean = String(name || "COKITOMI Gift").trim();
      return clean.length > maxLen ? `${clean.slice(0, maxLen - 1).trim()}…` : clean;
    }

    function pickByCollection(products, colId, usedIds = new Set()) {
      const inCol = products.find((p) => !usedIds.has(p.id) && Array.isArray(p.collections) && p.collections.includes(colId));
      if (inCol) {
        usedIds.add(inCol.id);
        return inCol;
      }
      const anyCol = products.find((p) => Array.isArray(p.collections) && p.collections.includes(colId));
      if (anyCol) {
        usedIds.add(anyCol.id);
        return anyCol;
      }
      const unused = products.find((p) => !usedIds.has(p.id)) || products[0] || null;
      if (unused) usedIds.add(unused.id);
      return unused;
    }

    function recommendFromCatalog(query) {
      const q = query.toLowerCase();
      const products = getLiveCatalog();

      if (/order|track|shipping|delivery|package|arrive|status|return|refund/.test(q)) {
        return {
          reply: "Here's how we can support your order & delivery: Orders are processed in 1–3 business days and delivered in 7–14 business days (US) or 10–18 business days (international), with Free US Shipping on orders $75+. Check your status anytime in Account → Orders or email support@cokitomi.shop.",
          recommendation: null,
        };
      }

      if (/hug|point|promo|coupon|discount|reward|tier/.test(q)) {
        return {
          reply: "Hug Points Support: You earn 10 Hug Points per $1 spent (plus +50 pts for saving a Date Reminder). Redeem 500 pts for $5 Off, 1,000 pts for $12 Off, or 2,000 pts for $25 Off! Choosing a Gift Bundle below helps you hit reward tiers & Free US Shipping faster.",
          recommendation: null,
        };
      }

      if (/bundle|package|combo|set|budget|price range|under|worth|choosing a gift/.test(q)) {
        const used1 = new Set();
        const b1Items = [
          pickByCollection(products, "best-sellers", used1),
          pickByCollection(products, "rose-teddy-bears", used1),
        ].filter(Boolean);

        const used2 = new Set();
        const b2Items = [
          pickByCollection(products, "rose-bouquets", used2),
          pickByCollection(products, "anniversary-gifts", used2),
        ].filter(Boolean);

        const used3 = new Set();
        const b3Items = [
          pickByCollection(products, "giant-teddy-bears", used3),
          pickByCollection(products, "luxury-teddy-bears", used3),
          pickByCollection(products, "birthday-gifts", used3),
        ].filter(Boolean);

        const buildBundle = (name, items, perks) => {
          const total = items.reduce((sum, p) => sum + Number(p.price || 0), 0);
          const pts = Math.round(total * 10);
          const shipNote = total >= 75 ? "Unlocks FREE US Shipping ($75+)" : "Add 1 more keepsake for Free US Shipping";
          return {
            name,
            total,
            includes: items.map((p) => shortTitle(p.name)).join(" + "),
            worthIt: `${perks} • ${shipNote} • Earns ~${pts.toLocaleString()} Hug Points. Tap below to go straight to your bag.`,
            items,
            productIds: items.map((p) => p.id),
          };
        };

        return {
          reply: "Here are 3 curated COKITOMI Gift Bundles from our live catalogue. Tap any bundle to add all items and go straight to your shopping bag:",
          recommendation: {
            bundles: [
              buildBundle("Sweetheart Duo Bundle", b1Items, "Thoughtful 2-piece bestseller + rose bear pairing"),
              buildBundle("Romantic Rose & Keepsake Bundle", b2Items, "Signature bouquet + anniversary keepsake"),
              buildBundle("Grand Celebration Trio", b3Items, "3-piece luxury surprise for milestone moments"),
            ],
          },
        };
      }

      if (/remind|date|forget|calendar|remember/.test(q)) {
        remBox.hidden = false;
        return {
          reply: "I opened our Date Reminder tool below! Save your partner's or loved one's date, download a calendar alert, and earn +50 Hug Points.",
          recommendation: null,
        };
      }
      if (/^(hi|hello|hey|support|help|need support)/.test(q) || (/support|help|assist/.test(q) && !/spouse|wife|husband|partner|romantic|anniversary|birthday/.test(q))) {
        return {
          reply: "I'm here to help! What kind of support do you need today?\n1. Gift & Bundle recommendations (tap 'Gift Bundles' below)\n2. Order tracking & shipping help\n3. Hug Points & promo codes\n4. Special Date Reminders\nJust type your question or tap one of the support buttons below.",
          recommendation: null,
        };
      }
      if (/spouse|wife|husband|partner|romantic|girlfriend|boyfriend|valentine|love|rose/.test(q)) {
        return {
          reply: "For your partner, this romantic rose-themed pick is one of our most loved surprises — warm, timeless, and PriceGuard verified:",
          recommendation: { product: pickByCollection(products, "rose-teddy-bears"), collectionId: "rose-teddy-bears" },
        };
      }
      if (/anniversary|milestone|year/.test(q)) {
        return {
          reply: "To celebrate an anniversary, this keepsake from our Anniversary Gifts collection makes an unforgettable surprise:",
          recommendation: { product: pickByCollection(products, "anniversary-gifts"), collectionId: "anniversary-gifts" },
        };
      }
      if (/birthday|bday|friend|mom|sister/.test(q)) {
        return {
          reply: "For a birthday surprise that brings an instant smile, here is a top pick from our Birthday Gifts collection:",
          recommendation: { product: pickByCollection(products, "birthday-gifts"), collectionId: "birthday-gifts" },
        };
      }
      if (/big|giant|huge|cozy|cuddle|cloud/.test(q)) {
        return {
          reply: "If you want a big, cozy hug they can sink into, check out this oversized favourite from our Giant Teddy Bears collection:",
          recommendation: { product: pickByCollection(products, "giant-teddy-bears"), collectionId: "giant-teddy-bears" },
        };
      }
      return {
        reply: "Not sure what support you need yet? You can ask about Order & Delivery, Hug Points, Date Reminders, or check out this top Best Seller:",
        recommendation: { product: pickByCollection(products, "best-sellers"), collectionId: "best-sellers" },
      };
    }

    function loadReminders() {
      try {
        const list = JSON.parse(localStorage.getItem("cokitomi_date_reminders") || "[]");
        return Array.isArray(list) ? list : [];
      } catch { return []; }
    }

    function downloadIcs(rem) {
      const ymd = String(rem.date || "").replaceAll("-", "");
      if (!/^\d{8}$/.test(ymd)) return;
      const ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//COKITOMI.SHOP//Gift Reminder//EN",
        "BEGIN:VEVENT",
        `UID:cokitomi-${ymd}-${Date.now()}@cokitomi.shop`,
        `DTSTAMP:${ymd}T090000Z`,
        `DTSTART;VALUE=DATE:${ymd}`,
        `SUMMARY:COKITOMI Reminder: ${rem.person}'s ${rem.occasion}`,
        "DESCRIPTION:Time to surprise them with a thoughtful COKITOMI teddy bear gift at https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");
      const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cokitomi-${rem.occasion.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`;
      a.click();
      URL.revokeObjectURL(url);
    }

    function renderReminders() {
      if (!remList) return;
      const reminders = loadReminders();
      remList.replaceChildren();
      for (const rem of reminders.slice(0, 4)) {
        const row = document.createElement("div");
        row.className = "concierge-saved-item";
        const daysLeft = Math.ceil((Date.parse(`${rem.date}T00:00:00`) - Date.now()) / 86_400_000);
        const label = document.createElement("span");
        label.textContent = `${rem.person} · ${rem.occasion} (${rem.date}${Number.isFinite(daysLeft) && daysLeft >= 0 ? ` · in ${daysLeft}d` : ""})`;
        const calBtn = document.createElement("button");
        calBtn.type = "button";
        calBtn.className = "chat-mini-btn is-ghost";
        calBtn.textContent = "Add to Calendar";
        calBtn.addEventListener("click", () => downloadIcs(rem));
        row.append(label, calBtn);
        remList.append(row);
      }
    }

    remBox?.addEventListener("submit", (e) => {
      e.preventDefault();
      const person = document.getElementById("remPerson").value.trim();
      const occasion = document.getElementById("remOccasion").value;
      const date = document.getElementById("remDate").value;
      if (!person || !date) return;
      const list = loadReminders();
      list.unshift({ person, occasion, date });
      try { localStorage.setItem("cokitomi_date_reminders", JSON.stringify(list.slice(0, 12))); } catch {}
      const pts = getHugPointsState();
      if (!pts.reminderClaimed) {
        pts.points += 50;
        pts.reminderClaimed = true;
        saveHugPointsState(pts);
        refreshRewardsUI();
      }
      renderReminders();
      remBox.reset();
      appendMessage(`Saved! I'll remember ${person}'s ${occasion} on ${date}. You can also click "Add to Calendar" so your phone alerts you ahead of time.`);
    });

    function toggleConcierge(forceOpen) {
      const open = typeof forceOpen === "boolean" ? forceOpen : !panel.classList.contains("is-open");
      panel.classList.toggle("is-open", open);
      panel.setAttribute("aria-hidden", String(!open));
      if (open && !messagesHost.children.length) {
        appendMessage("Hi! Welcome to COKITOMI Support. Do you need support today? Tell me what kind of support you need — Gift & Bundle selection, Order & Delivery help, Hug Points & promos, or Date Reminders.");
      }
    }

    fab.addEventListener("click", () => toggleConcierge());
    closeBtn?.addEventListener("click", () => toggleConcierge(false));

    chips?.addEventListener("click", (e) => {
      const chip = e.target.closest(".chat-chip");
      if (!chip) return;
      if (chip.dataset.toggleReminder) {
        remBox.hidden = !remBox.hidden;
        if (!remBox.hidden) renderReminders();
        return;
      }
      const prompt = chip.dataset.prompt || "";
      if (!prompt) return;
      appendMessage(prompt, true);
      const res = recommendFromCatalog(prompt);
      appendMessage(res.reply, false, res.recommendation);
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      appendMessage(text, true);
      const res = recommendFromCatalog(text);
      appendMessage(res.reply, false, res.recommendation);
    });

    renderReminders();
  }

  initScrollStory();
  initCollectionsNavigator();
  initScrollReveals();
  initRewardsTiers();
  initWelcomeAuthModal();
  initGiftConcierge();
})();
