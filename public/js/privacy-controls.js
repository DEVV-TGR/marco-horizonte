let dialog;
function openPrivacy() {
  dialog?.remove();
  dialog = document.createElement('dialog'); dialog.className = 'privacy-dialog'; dialog.setAttribute('aria-labelledby', 'privacy-title');
  dialog.innerHTML = `<form method="dialog"><span class="eyebrow">A SUA PRIVACIDADE</span><h2 id="privacy-title">Só o necessário.</h2><p>Usamos um cookie para a sessão do painel e armazenamento para funcionalidades que escolhe, como guardar lojas favoritas. Não usamos cookies de publicidade ou de medição.</p><div class="privacy-essential"><b>Tecnologias essenciais</b><span>Sempre ativas</span></div><p>A newsletter é uma escolha separada, confirmada por e-mail. Pode cancelá-la em qualquer mensagem recebida.</p><a href="/cookies/">Consultar cookies e tecnologias semelhantes →</a><button class="btn" value="close">Fechar</button></form>`;
  document.body.append(dialog); dialog.showModal();
}
document.addEventListener('click', event => { if (event.target.closest('[data-privacy-settings]')) openPrivacy(); });
// This notice informs; it does not claim consent for optional tracking.
try {
  if (!localStorage.getItem('mh-privacy-notice-v1')) {
    const notice = document.createElement('aside'); notice.className = 'privacy-notice'; notice.setAttribute('aria-label', 'Informação de privacidade');
    notice.innerHTML = '<div><b>A sua privacidade, por perto.</b><p>Usamos apenas tecnologias essenciais e funcionalidades que escolhe. <a href="/cookies/">Saiba mais</a>.</p></div><button type="button">Entendido</button>';
    notice.querySelector('button').onclick = () => { try { localStorage.setItem('mh-privacy-notice-v1', 'seen'); } catch {} notice.remove(); };
    document.body.append(notice);
  }
} catch { /* A blocked preference store must never prevent browsing. */ }
