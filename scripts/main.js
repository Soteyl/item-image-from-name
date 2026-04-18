const MODULE_ID = "item-image-from-name";
const OPENAI_IMAGE_ENDPOINT = "https://api.openai.com/v1/images/generations";
const DEFAULT_PROMPT =
  "A stylized high-fantasy illustration of a single DnD item: {name}. Bright clean lighting, controlled medium saturation (avoid over-vivid/neon colors), and clear silhouette. Background must be a soft gradient that matches the item's dominant color scheme (for example: skull -> gray/charcoal gradient, flower -> muted green botanical gradient, fire-themed item -> warm amber/rust gradient, ice-themed item -> cool slate-blue/cyan gradient). Avoid flat milky neutral backgrounds. Keep it non-magical unless the name explicitly implies magic. No text, no labels, no letters.";

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "openaiToken", {
    name: "OpenAI API Token",
    hint: "OpenAI token used for image generation requests.",
    scope: "world",
    config: true,
    type: String,
    default: ""
  });

  game.settings.register(MODULE_ID, "promptTemplate", {
    name: "Prompt Template",
    hint: "Template used to generate item art. Use {name} as placeholder for item name.",
    scope: "world",
    config: true,
    type: String,
    default: DEFAULT_PROMPT
  });
});

Hooks.once("ready", async () => {
  const value = String(game.settings.get(MODULE_ID, "promptTemplate") || "").trim();
  if (
    !value
    || value === "IIFN.Settings.Prompt.Default"
    || value.includes("light neutral background")
    || value.includes("vivid colors")
  ) {
    await game.settings.set(MODULE_ID, "promptTemplate", DEFAULT_PROMPT);
  }
});

async function ensureFolder(path) {
  const parts = path.split("/").filter(Boolean);
  let current = "";
  for (const part of parts) {
    const next = current ? `${current}/${part}` : part;
    try {
      // eslint-disable-next-line no-await-in-loop
      await FilePicker.createDirectory("data", next);
    } catch {
      // already exists
    }
    current = next;
  }
}

function dataUrlToFile(dataUrl, filename) {
  const [meta, base64] = dataUrl.split(",");
  const mime = (meta.match(/data:(.*);base64/) || [])[1] || "image/png";
  const ext = mime.includes("webp") ? "webp" : mime.includes("jpeg") ? "jpg" : "png";
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new File([arr], `${filename}.${ext}`, { type: mime });
}

async function uploadDataUrl(dataUrl, baseName) {
  const folder = MODULE_ID;
  await ensureFolder(folder);
  const file = dataUrlToFile(dataUrl, `${baseName}_${Date.now()}`);
  const out = await FilePicker.upload("data", folder, file, {}, { notify: false });
  return out?.path || null;
}

function buildPrompt(itemName) {
  const template = game.settings.get(MODULE_ID, "promptTemplate") || DEFAULT_PROMPT;
  return template.replaceAll("{name}", itemName);
}

function getTypePromptCorrection(item) {
  const type = String(item?.type || "").toLowerCase();
  switch (type) {
    case "weapon":
      return "Depict it as a usable weapon with clear grip/handle and combat-ready proportions.";
    case "equipment":
      return "Depict it as practical adventuring equipment; avoid overdecorating unless the name implies rarity.";
    case "consumable":
      return "Depict it as a small consumable item (vial, flask, scroll, ration, or similar), compact and portable.";
    case "tool":
      return "Depict it as a functional crafted tool with practical details and wear.";
    case "loot":
      return "Depict it as mundane treasure/loot, generally non-magical unless explicitly implied by the name.";
    case "container":
      return "Depict it as a container (bag, pouch, chest, coffer, or case) with readable opening/closure details.";
    case "spell":
      return "Depict a symbolic spell motif or arcane effect iconography rather than a physical handheld object.";
    default:
      return "";
  }
}

async function generateImageForItem(item, app) {
  if (!item?.isOwner) {
    ui.notifications.warn(game.i18n.localize("IIFN.Notify.MissingOwner"));
    return;
  }
  const name = String(item?.name || "").trim();
  if (!name) {
    ui.notifications.warn(game.i18n.localize("IIFN.Notify.MissingName"));
    return;
  }

  const token = String(game.settings.get(MODULE_ID, "openaiToken") || "").trim();
  if (!token) {
    ui.notifications.error(game.i18n.localize("IIFN.Notify.MissingToken"));
    return;
  }

  const typeCorrection = getTypePromptCorrection(item);
  const finalPrompt = typeCorrection ? `${buildPrompt(name)} ${typeCorrection}` : buildPrompt(name);

  const body = {
    model: "gpt-image-1-mini",
    prompt: finalPrompt,
    n: 1,
    size: "1024x1024",
    quality: "low",
    output_format: "png"
  };

  let b64 = null;
  try {
    const response = await fetch(OPENAI_IMAGE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      console.error("[IIFN] OpenAI image error", response.status, errText);
      ui.notifications.error(game.i18n.localize("IIFN.Notify.ImageFailed"));
      return;
    }

    const data = await response.json();
    b64 = data?.data?.[0]?.b64_json || null;
  } catch (err) {
    console.error("[IIFN] Image request failed", err);
    ui.notifications.error(game.i18n.localize("IIFN.Notify.ImageFailed"));
    return;
  }

  if (!b64) {
    ui.notifications.error(game.i18n.localize("IIFN.Notify.ImageFailed"));
    return;
  }

  const safeName = name.replace(/[^a-zA-Z0-9 ]/g, "").trim().replace(/\s+/g, "_").toLowerCase() || "item";
  const path = await uploadDataUrl(`data:image/png;base64,${b64}`, safeName);
  if (!path) {
    ui.notifications.error(game.i18n.localize("IIFN.Notify.ImageFailed"));
    return;
  }

  await item.update({ img: path });
  if (app?.render) app.render(false);
  ui.notifications.info(game.i18n.format("IIFN.Notify.ImageDone", { name }));
}

function attachControl(app, controls) {
  if (!app?.document) return;
  if (app.document.documentName !== "Item") return;
  if ((controls || []).some(c => c?.class === "iifn-generate-image" || c?.action === "iifn-generate-image")) return;

  controls.unshift({
    action: "iifn-generate-image",
    class: "iifn-generate-image",
    label: game.i18n.localize("IIFN.Button.Label"),
    tooltip: game.i18n.localize("IIFN.Button.Tooltip"),
    icon: "fas fa-image",
    ownership: "OWNER",
    onClick: () => generateImageForItem(app.document, app),
    onclick: () => generateImageForItem(app.document, app)
  });
}

Hooks.on("getItemSheetHeaderButtons", (app, buttons) => attachControl(app, buttons));
Hooks.on("getApplicationHeaderButtons", (app, buttons) => attachControl(app, buttons));
Hooks.on("getHeaderControlsApplicationV2", (app, controls) => attachControl(app, controls));

Hooks.once("tidy5e-sheet.ready", (api) => {
  api?.registerItemHeaderControls?.({
    controls: [{
      icon: "fas fa-image",
      label: game.i18n.localize("IIFN.Button.Label"),
      onClickAction() {
        return generateImageForItem(this?.document, this);
      }
    }]
  });
});
