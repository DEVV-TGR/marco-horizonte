# Logo transparente — 7 de outubro de 2026

Remoção do fundo com a ferramenta nativa ImageGen, em modo de edição e com saída transparente. Os ficheiros originais fornecidos pela marca permanecem conservados. O cabeçalho, o rodapé e a barra lateral do painel partilham o mesmo PNG; os dois documentos usam também o mesmo símbolo no favicon.

## Ficheiros usados

- `assets/logo-marco-horizonte-transparente-v5.png`: logo horizontal, 512 × 186 px, PNG com canal alpha real.
- `assets/simbolo-marco-horizonte-transparente-v5.png`: símbolo MH, 192 × 192 px.
- `assets/favicon-marco-horizonte-v5.png`: ícone de navegador, 64 × 64 px.
- `assets/apple-touch-icon-v5.png`: ícone, 180 × 180 px.
- Os dois ficheiros `*-original.png` guardam as saídas de edição antes da exportação para o site.

## Prompt — logo horizontal

+Use case: background-extraction
Asset type: transparent logo cutout for the existing Marco Horizonte supermarket website.
Input image 1: edit target; supplied original official logo, 1166 x 360 pixels, horizontal.
Primary request: REMOVE ONLY the solid blue rectangular canvas/background surrounding the original logo, making that background genuinely transparent (alpha). Preserve the original logo exactly, at the same proportions. This is a precise cutout, not a redesign.
Text to preserve exactly as shown: "Marco", "Horizonte", "SUPERMERCADOS".
Keep all logo pixels and design: the orange/white/blue MH shopping bag symbol with white arch handle on the left, orange Marco lettering, blue Horizonte lettering with its connected white outline, and white SUPERMERCADOS text below. Preserve the internal blue fills within the shopping bag icon and the blue Horizonte letterforms even though they are similar in colour to the background. The exterior blue canvas outside the bag shape, outside the wordmark outline, and around/between the standalone white SUPERMERCADOS letters must become transparent. Keep the handle, all fine white contours and crisp antialiased edges intact.
Do not change the font, spelling, shapes, colours, layout, shadows or relative size. No added white rectangle, no navy rectangle, no matte, no checkerboard baked into the image, no glow, no new text, no padding invention, no perspective. Export a clean horizontal transparent PNG, tightly framed with a small consistent transparent margin, suitable on navy, cream, white and orange website backgrounds.

## Prompt — símbolo

+Use case: background-extraction
Asset type: authentic transparent favicon and app icon for Marco Horizonte supermarkets.
Input image 1: supplied official logo edit target. Extract only the MH shopping bag symbol from the LEFT of this image; omit the entire Marco Horizonte SUPERMERCADOS wordmark to the right.
Primary request: precise cutout of the existing shopping bag icon, centred in a square transparent PNG. Remove only the external solid blue backdrop outside the bag and its handle. Keep the original orange/white/blue MH shopping bag shape EXACTLY, including the thin white arched handle, orange bag outline, large white M letter and the original blue H/internal blue regions. Keep all angles, proportions, white dots and original colours; do not redesign or redraw the logo. No other letters or elements from the right of the input.
Composition: isolated original icon centred in a square with 8% transparent breathing room around all sides; the full handle and all bag corners intact, crisp antialiased edges. Genuinely transparent alpha background. No coloured tile or rectangle, no white matte, no baked checkerboard, no glow/shadow additions, no mockup or perspective.
