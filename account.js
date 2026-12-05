(() => {
  "use strict";

  const API_BASE = "https://cokitomi-api.onrender.com";
  const money = (v, c = "USD") => new Intl.NumberFormat("en-US", { style: "currency", currency: c || "USD" }).format(Number(v || 0));

  const authPanel = document.getElementById("customerAuthPanel");
  const portalPanel = document.getElementById("customerPortalPanel");
  const authForm = document.getElementById("customerAuthForm");
  const signUpBtn = document.getElementById("custSignUpBtn");
  const signOutBtn = document.getElementById("custSignOutBtn");
  const authNotice = document.getElementById("custAuthNotice");
  const ordersHost = document.getElementById("customerOrdersHost");
  const profileForm = document.getElementById("customerProfileForm");
  const profileNotice = document.getElementById("profileNotice");

  const sb = window.cokitomiSupabase;
  if (!sb?.auth) {
    authNotice.textContent = "Account service is currently unavailable.";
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
    document.getElementById("profileFullName").value = profile?.full_name || "";
    document.getElementById("profilePhone").value = profile?.phone || "";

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

  authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    authNotice.textContent = "Signing in…";
    const email = document.getElementById("custEmail").value.trim();
    const password = document.getElementById("custPassword").value;
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error || !data?.session) {
      authNotice.textContent = error?.message || "Invalid email or password.";
      return;
    }
    authNotice.textContent = "";
    await renderPortal(data.session);
  });

  signUpBtn.addEventListener("click", async () => {
    const email = document.getElementById("custEmail").value.trim();
    const password = document.getElementById("custPassword").value;
    if (!email || password.length < 8) {
      authNotice.textContent = "Enter your email and a password of at least 8 characters.";
      return;
    }
    authNotice.textContent = "Creating your account…";
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) {
      authNotice.textContent = error.message;
      return;
    }
    if (data?.session) {
      await renderPortal(data.session);
    } else {
      authNotice.textContent = "Account created! Check your email inbox to confirm your address before signing in.";
    }
  });

  signOutBtn.addEventListener("click", async () => {
    await sb.auth.signOut();
    portalPanel.hidden = true;
    authPanel.hidden = false;
    authForm.reset();
  });

  profileForm.addEventListener("submit", async (e) => {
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

  sb.auth.getSession().then(({ data: { session } = {} }) => {
    if (session) void renderPortal(session);
  });
})();
