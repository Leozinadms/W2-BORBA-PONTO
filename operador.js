import { requireSupabase, isSupabaseConfigured, PHOTO_BUCKET } from "./config.js";

const form = document.querySelector("#operator-form");
const operatorName = document.querySelector("#operator-name");
const worksiteName = document.querySelector("#worksite-name");
const submitButton = document.querySelector("#submit-record");
const message = document.querySelector("#operator-message");
const progress = document.querySelector("#upload-progress");
const progressLabel = document.querySelector("#progress-label");
const progressBar = document.querySelector("#progress-bar");
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_SOURCE_SIZE = 25 * 1024 * 1024;
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

function report(text, success = false) {
  message.textContent = text;
  message.classList.toggle("success", success);
}

function setPhase(text, value = null) {
  progress.hidden = false;
  progressLabel.textContent = text;
  if (value === null) progressBar.removeAttribute("value");
  else progressBar.value = value;
}

function getCurrentLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Este navegador não oferece suporte à localização."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy
      }),
      (error) => {
        const messages = {
          1: "A autorização de localização foi negada. Autorize para enviar o registro.",
          2: "Não foi possível determinar sua localização. Tente novamente em uma área com sinal.",
          3: "A solicitação de localização expirou. Tente novamente."
        };
        reject(new Error(messages[error.code] || "Falha ao obter localização."));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
  });
}

function validatePhoto(file) {
  if (!file) throw new Error("Selecione a foto obrigatória do Timemark.");
  if (!allowedTypes.has(file.type)) throw new Error("Formato não permitido. Use JPG, PNG ou WebP; HEIC depende do suporte do navegador.");
  if (file.size > MAX_SOURCE_SIZE) throw new Error("O arquivo original ultrapassa 25 MB.");
  if (file.size === 0) throw new Error("O arquivo selecionado está vazio.");
}

async function optimizePhoto(file) {
  if (file.type !== "image/jpeg" || file.size < 4 * 1024 * 1024) return file;
  const imageUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = imageUrl;
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error("O navegador não conseguiu ler a imagem JPEG."));
    });
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Não foi possível otimizar a foto neste navegador.");
    context.drawImage(image, 0, 0);
    for (const quality of [0.94, 0.9, 0.86]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size < file.size * 0.95) {
        const optimized = new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
          type: "image/jpeg", lastModified: file.lastModified
        });
        if (optimized.size <= MAX_FILE_SIZE) return optimized;
      }
    }
    if (file.size <= MAX_FILE_SIZE) return file;
    throw new Error("A foto continua acima de 10 MB após otimização. Reduza o tamanho sem perder a legibilidade da marca-d'água.");
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

async function prepareAnonymousSession(client) {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  if (data.session) {
    if (data.session.user.is_anonymous) return;
    throw new Error("Este navegador está conectado a uma conta administrativa. Use uma janela privada ou saia antes de enviar como operador.");
  }
  const { error: signInError } = await client.auth.signInAnonymously();
  if (signInError) throw signInError;
}

async function initializeOperatorSession() {
  if (!isSupabaseConfigured()) throw new Error("O sistema ainda não está configurado. Avise a administração.");
  await prepareAnonymousSession(requireSupabase());
}

function uppercaseInput(input) {
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const upper = input.value.toLocaleUpperCase("pt-BR");
  if (upper !== input.value) {
    const upperBeforeStart = input.value.slice(0, start).toLocaleUpperCase("pt-BR").length;
    const upperBeforeEnd = input.value.slice(0, end).toLocaleUpperCase("pt-BR").length;
    input.value = upper;
    input.setSelectionRange(upperBeforeStart, upperBeforeEnd);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  report("");
  submitButton.disabled = true;
  progress.hidden = true;
  let uploadedPath = null;
  try {
    const enteredOperator = operatorName.value.trim().toLocaleUpperCase("pt-BR");
    const enteredWorksite = worksiteName.value.trim();
    if (enteredOperator.length < 2) {
      throw new Error("Digite seu nome completo (mínimo de 2 caracteres).");
    }
    if (enteredWorksite.length < 2) {
      throw new Error("Digite o nome da obra (mínimo de 2 caracteres).");
    }
    const sourceFile = document.querySelector("#photo-file").files[0];
    validatePhoto(sourceFile);
    if (!document.querySelector("#location-consent").checked) {
      throw new Error("A autorização para coletar a localização é necessária para este registro.");
    }
    const client = requireSupabase();
    await prepareAnonymousSession(client);
    setPhase("Obtendo localização atual…");
    const location = await getCurrentLocation();
    setPhase("Otimizando a foto sem reduzir a resolução…");
    const file = await optimizePhoto(sourceFile);
    if (file.size > MAX_FILE_SIZE) throw new Error("A foto ultrapassa o limite de 10 MB.");
    const requestId = crypto.randomUUID
      ? crypto.randomUUID()
      : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (digit) =>
        (Number(digit) ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> Number(digit) / 4).toString(16));
    setPhase("Validando registro e preparando envio seguro…", 15);
    const { data: intent, error: intentError } = await client.rpc("create_submission_intent", {
      p_request_id: requestId,
      p_operator_name: enteredOperator,
      p_worksite_name: enteredWorksite.toLocaleUpperCase("pt-BR"),
      p_event_type: document.querySelector("#event-type").value,
      p_content_type: file.type,
      p_file_size: file.size
    });
    if (intentError) throw intentError;
    if (!intent?.intent_id || !intent?.object_path) throw new Error("O servidor não retornou uma autorização válida para o envio.");
    setPhase("Enviando foto com segurança…");
    const { error: uploadError } = await client.storage.from(PHOTO_BUCKET).upload(intent.object_path, file, {
      contentType: file.type,
      cacheControl: "3600",
      upsert: false
    });
    if (uploadError) throw uploadError;
    uploadedPath = intent.object_path;
    setPhase("Confirmando foto e registro no servidor…", 80);
    const { data: finalized, error: finalizeError } = await client.rpc("finalize_submission", {
      p_intent_id: intent.intent_id,
      p_latitude: location.latitude,
      p_longitude: location.longitude,
      p_gps_accuracy_m: location.accuracy,
      p_photo_details: document.querySelector("#photo-details").value.trim() || null
    });
    if (finalizeError) throw finalizeError;
    if (!finalized?.record_id) throw new Error("O servidor não confirmou o registro.");
    setPhase("Envio confirmado", 100);
    report(finalized.review_status === "flagged"
      ? "Registro enviado e confirmado. Os nomes informados ficarão sinalizados para conferência da administração."
      : "Registro enviado e confirmado pelo servidor. O horário oficial será exibido no fuso de Cuiabá.", true);
    form.reset();
  } catch (error) {
    report(error.message || "Não foi possível concluir o envio. Verifique a conexão e tente novamente.");
    if (uploadedPath) {
      report(`${message.textContent} A foto pode ter sido carregada, mas o registro não foi confirmado; não repita sem verificar com a administração.`);
    }
  } finally {
    submitButton.disabled = false;
  }
});

operatorName.addEventListener("input", () => uppercaseInput(operatorName));
worksiteName.addEventListener("input", () => uppercaseInput(worksiteName));

initializeOperatorSession().catch((error) => {
  report(error.message || "Falha ao carregar os dados. Verifique a conexão.");
});
