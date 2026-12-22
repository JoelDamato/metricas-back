const DEFAULT_HOME_PATH = '/dashboard.html';
const MARKETING_HOME_PATH = '/views/marketing.html';
const LOGIN_WELCOME_STORAGE_KEY = 'metricas-play-login-welcome';
let loginInFlight = false;

function setLoginBusy(busy) {
  loginInFlight = busy;
  document.getElementById('loginForm').setAttribute('aria-busy', String(busy));
  document.getElementById('loginSubmit').disabled = busy;
  document.getElementById('loginSubmitLabel').textContent = busy ? 'Ingresando…' : 'Ingresar';
}

function togglePasswordVisibility() {
  const input = document.getElementById('password');
  const button = document.getElementById('togglePassword');
  const visible = input.type !== 'text';
  input.type = visible ? 'text' : 'password';
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
}

function resolveHomePath(response) {
  const explicitHomePath = response?.user?.permissions?.homePath;
  if (explicitHomePath) return explicitHomePath;
  return response?.user?.permissions?.onlyMarketingAccess === true
    ? MARKETING_HOME_PATH
    : DEFAULT_HOME_PATH;
}

async function checkSession() {
  try {
    const response = await window.http.getJson('/api/metricas/auth/session');
    window.location.href = resolveHomePath(response);
  } catch (error) {
    // sin sesión, seguimos
  }
}

async function handleLogin(event) {
  event.preventDefault();
  if (loginInFlight) return;
  setLoginBusy(true);
  const status = document.getElementById('authStatus');
  status.dataset.state = 'loading';
  status.textContent = 'Verificando tu cuenta…';

  try {
    const response = await window.http.postJson('/api/metricas/auth/login', {
      email: document.getElementById('email').value,
      password: document.getElementById('password').value
    });
    try {
      sessionStorage.setItem(LOGIN_WELCOME_STORAGE_KEY, '1');
    } catch (error) {
      // El almacenamiento opcional no debe impedir el ingreso.
    }
    status.dataset.state = 'success';
    status.textContent = 'Listo. Abriendo tu espacio…';
    window.location.href = resolveHomePath(response);
  } catch (error) {
    status.dataset.state = 'error';
    status.textContent = error.message || 'No pudimos ingresar. Volvé a intentarlo.';
    setLoginBusy(false);
  }
}

document.getElementById('loginForm').addEventListener('submit', handleLogin);
document.getElementById('togglePassword').addEventListener('click', togglePasswordVisibility);
checkSession();
