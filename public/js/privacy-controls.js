let dialog;
function openPrivacy() {
  dialog?.remove();
  dialog = document.createElement('dialog'); dialog.className = 'privacy-dialog'; dialog.setAttribute('aria-labelledby', 'privacy-title');
  dialog.innerHTML = `<form method="dialog"><h2 id="privacy-title">Preferências de privacidade</h2><p>O cookie de sessão é usado ao entrar no painel. As lojas favoritas e a escolha de ocultar o aviso ficam no próprio navegador.</p><p>O mapa externo carrega automaticamente na página das lojas. As pesquisas de morada só são enviadas quando as submete.</p><a href="/cookies/#escolhas">Gerir dados do navegador</a><button class="btn" value="close">Fechar</button></form>`;
  document.body.append(dialog); dialog.showModal();
}
document.addEventListener('click', event => { if (event.target.closest('[data-privacy-settings]')) openPrivacy(); });
// This notice informs; it does not claim consent for optional tracking.
try {
  if (!localStorage.getItem('mh-privacy-notice-v1')) {
    const notice = document.createElement('aside'); notice.className = 'privacy-notice'; notice.setAttribute('aria-label', 'Informação de privacidade');
    notice.innerHTML = '<div><b>Cookies e armazenamento no navegador</b><p>Usamos armazenamento para a sessão do painel e para recordar escolhas como as lojas favoritas. <a href="/cookies/">Consultar política de cookies</a>.</p></div><button type="button">Ocultar aviso</button>';
    notice.querySelector('button').onclick = () => { try { localStorage.setItem('mh-privacy-notice-v1', 'seen'); } catch {} notice.remove(); };
    document.body.append(notice);
  }
} catch { /* A blocked preference store must never prevent browsing. */ }
