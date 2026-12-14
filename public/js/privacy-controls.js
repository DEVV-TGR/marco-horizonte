// O site deixou de mostrar o aviso flutuante de cookies e a janela «Preferências de privacidade»: não guarda nada
// que precise de consentimento (ver /cookies/ e a decisão no PR dos textos legais). Este script fica só para limpar
// o que essa versão deixava, enquanto houver páginas que ainda o carregam.
try {
  localStorage.removeItem('mh-privacy-notice-v1');
} catch {
  // Armazenamento bloqueado: não há nada para limpar.
}
// Algumas páginas de uma só linha (404, contactos, newsletter, trabalhe connosco) ainda têm o botão antigo no HTML.
// É retirado aqui, e não no HTML, para não colidir com os PRs #20 e #21. Depois de integrados, tira-se do HTML e este passo deixa de ser preciso.
document.querySelectorAll('[data-privacy-settings]').forEach(button => button.remove());
