(() => {
  "use strict";

  const API_BASE = "https://cokitomi-api.onrender.com";
  const money = (v, c = "USD") => new Intl.NumberFormat("en-US", { style: "currency", currency: c || "USD" }).format(Number(v || 0));

  const authPanel = document.getElementById("customerAuthPanel");
  const portalPanel = document.getElementById("customerPortalPanel");
  const authForm = document.getElementById("customerAuthForm");
  const signOutBtn = document.getElementById("custSignOutBtn");
  const authNotice = document.getElementById("custAuthNotice");
  const ordersHost = document.getElementById("customerOrdersHost");
  const profileForm = document.getElementById("customerProfileForm");
  const profileNotice = document.getElementById("profileNotice");

  const authHeading = document.getElementById("customerAuthHeading");
  const primarySubmitBtn = document.getElementById("custPrimarySubmitBtn");
  const oauthLabel = document.getElementById("authOauthLabel");
  const modeSignUpBtn = document.getElementById("modeSignUpBtn");
  const modeSignInBtn = document.getElementById("modeSignInBtn");
  const tabEmailMethod = document.getElementById("tabEmailMethod");
  const tabPhoneMethod = document.getElementById("tabPhoneMethod");
  const emailMethodFields = document.getElementById("emailMethodFields");
  const phoneMethodFields = document.getElementById("phoneMethodFields");
  const confirmPasswordWrap = document.getElementById("confirmPasswordWrap");
  const phoneBackupEmailWrap = document.getElementById("phoneBackupEmailWrap");
  const inviteCodeWrap = document.getElementById("inviteCodeWrap");
  const termsWrap = document.getElementById("termsWrap");
  const promoPill = document.getElementById("authPromoPill");
  const promoClose = document.getElementById("authPromoClose");
  const sendEmailCodeBtn = document.getElementById("sendEmailCodeBtn");
  const sendPhoneCodeBtn = document.getElementById("sendPhoneCodeBtn");
  const googleBtn = document.getElementById("custGoogleBtn");

  let authMode = "signup"; // "signup" | "signin"
  let authMethod = "email"; // "email" | "phone"

  function setNotice(message, tone = "") {
    if (!authNotice) return;
    authNotice.textContent = message;
    authNotice.classList.remove("is-error", "is-success");
    if (tone === "error") authNotice.classList.add("is-error");
    if (tone === "success") authNotice.classList.add("is-success");
  }

  function syncAuthUI() {
    const isSignUp = authMode === "signup";
    const isPhone = authMethod === "phone";

    if (authHeading) authHeading.textContent = isSignUp ? "Create An Account" : "Sign In";
    if (primarySubmitBtn) primarySubmitBtn.textContent = isSignUp ? "Sign Up" : "Sign In";
    if (oauthLabel) oauthLabel.textContent = isSignUp ? "Or Sign Up with" : "Or Sign In with";

    modeSignUpBtn?.classList.toggle("is-active", isSignUp);
    modeSignUpBtn?.setAttribute("aria-selected", String(isSignUp));
    modeSignInBtn?.classList.toggle("is-active", !isSignUp);
    modeSignInBtn?.setAttribute("aria-selected", String(!isSignUp));

    tabEmailMethod?.classList.toggle("is-active", !isPhone);
    tabEmailMethod?.setAttribute("aria-selected", String(!isPhone));
    tabPhoneMethod?.classList.toggle("is-active", isPhone);
    tabPhoneMethod?.setAttribute("aria-selected", String(isPhone));

    if (emailMethodFields) emailMethodFields.hidden = isPhone;
    if (phoneMethodFields) phoneMethodFields.hidden = !isPhone;
    if (confirmPasswordWrap) confirmPasswordWrap.hidden = !isSignUp;
    if (inviteCodeWrap) inviteCodeWrap.hidden = !isSignUp;
    if (termsWrap) termsWrap.hidden = !isSignUp;
    if (phoneBackupEmailWrap) phoneBackupEmailWrap.hidden = !(isPhone && isSignUp);

    const pwInput = document.getElementById("custPassword");
    if (pwInput) pwInput.autocomplete = isSignUp ? "new-password" : "current-password";
    setNotice("");
  }

  modeSignUpBtn?.addEventListener("click", () => {
    authMode = "signup";
    syncAuthUI();
  });
  modeSignInBtn?.addEventListener("click", () => {
    authMode = "signin";
    syncAuthUI();
  });
  tabEmailMethod?.addEventListener("click", () => {
    authMethod = "email";
    syncAuthUI();
  });
  tabPhoneMethod?.addEventListener("click", () => {
    authMethod = "phone";
    syncAuthUI();
  });
  promoClose?.addEventListener("click", () => {
    if (promoPill) promoPill.hidden = true;
  });

  document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.togglePw);
      if (!target) return;
      target.type = target.type === "password" ? "text" : "password";
    });
  });

  function startCountdown(btn, seconds = 60) {
    if (!btn) return;
    let left = seconds;
    btn.disabled = true;
    btn.textContent = `${left}s`;
    const timer = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        window.clearInterval(timer);
        btn.disabled = false;
        btn.textContent = "Send";
      } else {
        btn.textContent = `${left}s`;
      }
    }, 1000);
  }

  function formatE164Phone() {
    const prefix = document.getElementById("custPhoneCodePrefix")?.value || "+1";
    const raw = (document.getElementById("custPhoneNumber")?.value || "").replace(/[^\d]/g, "");
    if (!raw) return "";
    const trimmed = raw.replace(/^0+/, "");
    return `${prefix}${trimmed}`;
  }

  syncAuthUI();

  const sb = window.cokitomiSupabase;
  if (!sb?.auth) {
    setNotice("Account service is currently unavailable.", "error");
    return;
  }

  async function renderPortal(session) {
    authPanel.hidden = true;
    portalPanel.hidden = false;

    const { data: profile } = await sb
      .from("customer_profiles")
      .select("full_name, phone")
      .eq("id", session.user.id)
      .maybeSingle();
    document.getElementById("profileFullName").value = profile?.full_name || session.user.user_metadata?.full_name || "";
    document.getElementById("profilePhone").value = profile?.phone || session.user.phone || "";

    ordersHost.replaceChildren();
    try {
      const res = await fetch(`${API_BASE}/api/orders/mine`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const body = await res.json().catch(() => ({}));
      const orders = Array.isArray(body.orders) ? body.orders : [];
      if (!orders.length) {
        const p = document.createElement("p");
        p.className = "checkout-note";
        p.textContent = "You have not placed any orders yet.";
        ordersHost.append(p);
        return;
      }

      for (const order of orders) {
        const card = document.createElement("article");
        card.className = "account-order-card";
        const head = document.createElement("div");
        head.className = "account-head-row";
        const title = document.createElement("strong");
        title.textContent = `${order.order_number} · ${money(order.total, order.currency)}`;
        const status = document.createElement("span");
        status.className = "badge";
        status.textContent = String(order.status || "pending").replaceAll("_", " ");
        head.append(title, status);

        const meta = document.createElement("p");
        meta.className = "checkout-note";
        meta.textContent = `Placed ${new Date(order.created_at).toLocaleDateString()}`;
        card.append(head, meta);

        if (order.tracking_number) {
          const track = document.createElement("p");
          track.className = "checkout-note";
          track.textContent = `Tracking: ${order.tracking_number} `;
          if (order.tracking_url && /^https:\/\//i.test(order.tracking_url)) {
            const link = document.createElement("a");
            link.href = order.tracking_url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.className = "text-link";
            link.textContent = "Track package →";
            track.append(link);
          }
          card.append(track);
        }

        ordersHost.append(card);
      }
    } catch {
      const p = document.createElement("p");
      p.className = "checkout-note";
      p.textContent = "Unable to load orders right now.";
      ordersHost.append(p);
    }
  }

  sendEmailCodeBtn?.addEventListener("click", async () => {
    const email = (document.getElementById("custEmail")?.value || "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setNotice("Please enter a valid email address first.", "error");
      return;
    }
    setNotice("Sending verification code to your email…");
    const { error } = await sb.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: authMode === "signup" },
    });
    if (error) {
      setNotice(error.message || "Could not send verification code.", "error");
      return;
    }
    startCountdown(sendEmailCodeBtn, 60);
    setNotice("Verification code sent! Check your email inbox.", "success");
  });

  sendPhoneCodeBtn?.addEventListener("click", async () => {
    const phone = formatE164Phone();
    if (!phone || phone.length < 8) {
      setNotice("Please enter a valid phone number first.", "error");
      return;
    }
    setNotice("Sending SMS verification code…");
    const { error } = await sb.auth.signInWithOtp({
      phone,
      options: { shouldCreateUser: authMode === "signup" },
    });
    if (error) {
      setNotice(error.message || "SMS verification is not enabled yet. Please use Email or Google.", "error");
      return;
    }
    startCountdown(sendPhoneCodeBtn, 60);
    setNotice("SMS verification code sent to your phone.", "success");
  });

  authForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const isSignUp = authMode === "signup";
    const isPhone = authMethod === "phone";
    const password = document.getElementById("custPassword")?.value || "";
    const confirmPassword = document.getElementById("custConfirmPassword")?.value || "";
    const inviteCode = (document.getElementById("custInviteCode")?.value || "").trim();
    const [countryCode, currency] = (document.getElementById("custCountry")?.value || "US|USD").split("|");

    if (isSignUp) {
      const termsChecked = Boolean(document.getElementById("custTermsCheck")?.checked);
      if (!termsChecked) {
        setNotice("Please agree to our Privacy Policy and Terms & Conditions.", "error");
        return;
      }
      if (password.length < 8) {
        setNotice("Password must be at least 8 characters.", "error");
        return;
      }
      if (password !== confirmPassword) {
        setNotice("Passwords do not match. Please confirm your password.", "error");
        return;
      }
    }

    if (primarySubmitBtn) primarySubmitBtn.disabled = true;

    try {
      if (!isPhone) {
        const email = (document.getElementById("custEmail")?.value || "").trim();
        const emailCode = (document.getElementById("custEmailCode")?.value || "").trim();
        if (!email) {
          setNotice("Please enter your email address.", "error");
          return;
        }

        if (emailCode) {
          setNotice("Verifying your code…");
          const { data, error } = await sb.auth.verifyOtp({ email, token: emailCode, type: "email" });
          if (error || !data?.session) {
            setNotice(error?.message || "Invalid or expired verification code.", "error");
            return;
          }
          if (isSignUp && password.length >= 8) {
            await sb.auth.updateUser({
              password,
              data: { country: countryCode, currency, invite_code: inviteCode || undefined },
            });
          }
          setNotice("");
          await renderPortal(data.session);
          return;
        }

        if (isSignUp) {
          setNotice("Creating your account…");
          const { data, error } = await sb.auth.signUp({
            email,
            password,
            options: {
              data: { country: countryCode, currency, invite_code: inviteCode || undefined },
            },
          });
          if (error) {
            setNotice(error.message, "error");
            return;
          }
          if (data?.session) {
            setNotice("");
            await renderPortal(data.session);
          } else {
            setNotice("Account created! Check your email inbox to confirm your address before signing in.", "success");
          }
          return;
        }

        setNotice("Signing in…");
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error || !data?.session) {
          setNotice(error?.message || "Invalid email or password.", "error");
          return;
        }
        setNotice("");
        await renderPortal(data.session);
        return;
      }

      // Phone Number flow
      const phone = formatE164Phone();
      const phoneCode = (document.getElementById("custPhoneCode")?.value || "").trim();
      const backupEmail = (document.getElementById("custBackupEmail")?.value || "").trim();
      if (!phone || phone.length < 8) {
        setNotice("Please enter a valid phone number.", "error");
        return;
      }

      if (phoneCode) {
        setNotice("Verifying SMS code…");
        const { data, error } = await sb.auth.verifyOtp({ phone, token: phoneCode, type: "sms" });
        if (error || !data?.session) {
          setNotice(error?.message || "Invalid or expired SMS verification code.", "error");
          return;
        }
        if (isSignUp && password.length >= 8) {
          await sb.auth.updateUser({
            password,
            data: { backup_email: backupEmail || undefined, invite_code: inviteCode || undefined },
          });
        }
        setNotice("");
        await renderPortal(data.session);
        return;
      }

      if (isSignUp) {
        setNotice("Creating your account…");
        const { data, error } = await sb.auth.signUp({
          phone,
          password,
          options: {
            data: { backup_email: backupEmail || undefined, invite_code: inviteCode || undefined },
          },
        });
        if (error) {
          setNotice(error.message || "Phone sign up failed. Try Email or Google.", "error");
          return;
        }
        if (data?.session) {
          setNotice("");
          await renderPortal(data.session);
        } else {
          setNotice("Account created! Enter the SMS verification code sent to your phone.", "success");
        }
        return;
      }

      setNotice("Signing in…");
      const { data, error } = await sb.auth.signInWithPassword({ phone, password });
      if (error || !data?.session) {
        setNotice(error?.message || "Invalid phone number or password.", "error");
        return;
      }
      setNotice("");
      await renderPortal(data.session);
    } finally {
      if (primarySubmitBtn) primarySubmitBtn.disabled = false;
    }
  });

  googleBtn?.addEventListener("click", async () => {
    setNotice("Redirecting to Google…");
    const redirectTo = window.location.href.split("#")[0];
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    if (error) {
      setNotice(error.message || "Google sign-in is not available right now.", "error");
    }
  });

  signOutBtn?.addEventListener("click", async () => {
    await sb.auth.signOut();
    portalPanel.hidden = true;
    authPanel.hidden = false;
    authForm?.reset();
    syncAuthUI();
  });

  profileForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const { data: { session } = {} } = await sb.auth.getSession();
    if (!session?.user) return;
    profileNotice.textContent = "Saving…";
    const payload = {
      id: session.user.id,
      full_name: document.getElementById("profileFullName").value.trim() || null,
      phone: document.getElementById("profilePhone").value.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from("customer_profiles").upsert(payload);
    profileNotice.textContent = error ? "Could not save profile." : "Profile saved.";
  });

  sb.auth.onAuthStateChange((_event, session) => {
    if (session) void renderPortal(session);
  });

  sb.auth.getSession().then(({ data: { session } = {} }) => {
    if (session) void renderPortal(session);
  });
})();
