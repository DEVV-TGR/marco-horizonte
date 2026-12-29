// Datas de validade das publicações, iguais na página inicial e no leitor.
// O meio-dia local evita que a data mude de dia, seja qual for o fuso do visitante.
export function formatDate(d) {
  return d
    ? new Intl.DateTimeFormat("pt-PT", {
        day: "numeric",
        month: "long",
      }).format(new Date(`${d}T12:00:00`))
    : "";
}
