// Configuração do login (Supabase, projeto Moto).
// Aqui vai SÓ a chave pública "publishable" (sb_publishable_...), que pode ficar no app e no Git.
// Nunca coloque aqui a chave secret (sb_secret_...) nem a service_role: elas dão acesso total ao banco.
// Onde achar: Supabase → Project Settings → API Keys → Publishable key.
window.MOTOKM_AUTH_CONFIG = {
  url: 'https://ilhptuculwotguszoiez.supabase.co',
  publishableKey: '',          // ← cole aqui a chave sb_publishable_...
  // Endereço de retorno do app (Google e "Esqueci minha senha").
  // Precisa estar em Supabase → Authentication → URL Configuration → Redirect URLs.
  nativeRedirect: 'br.motokm.app://auth/callback'
};
