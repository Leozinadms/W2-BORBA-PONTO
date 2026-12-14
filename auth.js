import { requireSupabase, supabase, isSupabaseConfigured } from "./config.js";

const form = document.querySelector("#login-form");
const message = document.querySelector("#login-message");
const submit = document.querySelector("#login-submit");
const password = document.querySelector("#password");

function showMessage(text, success = false) {
  message.textContent = text;
  message.classList.toggle("success", success);
}

async function verifyAdministrator(client, userId) {
  const { data, error } = await client
    .from("administrators")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

if (!isSupabaseConfigured()) {
  showMessage("O Supabase ainda não foi configurado. Consulte o README.md.");
  submit.disabled = true;
} else {
  const client = requireSupabase();
  client.auth.getSession().then(async ({ data }) => {
    if (data.session && await verifyAdministrator(client, data.session.user.id)) {
      window.location.replace("admin.html");
    }
  }).catch((error) => showMessage(error.message));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage("");
    submit.disabled = true;
    submit.textContent = "Verificando…";
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: form.elements.email.value.trim(),
        password: form.elements.password.value
      });
      if (error) throw error;
      if (!(await verifyAdministrator(client, data.user.id))) {
        await client.auth.signOut();
        throw new Error("Esta conta não possui acesso administrativo.");
      }
      window.location.replace("admin.html");
    } catch (error) {
      showMessage(error.message || "Não foi possível entrar. Verifique suas credenciais e tente novamente.");
    } finally {
      submit.disabled = false;
      submit.textContent = "Entrar";
    }
  });

  document.querySelector("#forgot-password").addEventListener("click", async () => {
    const email = form.elements.email.value.trim();
    if (!email) {
      showMessage("Informe seu e-mail para receber o link de recuperação.");
      form.elements.email.focus();
      return;
    }
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}${window.location.pathname.replace(/login\.html$/, "login.html")}`
      });
      if (error) throw error;
      showMessage("Se o e-mail estiver cadastrado, você receberá as instruções de recuperação.", true);
    } catch (error) {
      showMessage(error.message || "Não foi possível solicitar a recuperação agora.");
    }
  });
}

document.querySelector("#toggle-password").addEventListener("click", (event) => {
  const visible = password.type === "password";
  password.type = visible ? "text" : "password";
  event.currentTarget.textContent = visible ? "Ocultar" : "Mostrar";
  event.currentTarget.setAttribute("aria-label", visible ? "Ocultar senha" : "Mostrar senha");
});

export { verifyAdministrator };
