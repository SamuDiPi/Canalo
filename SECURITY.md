# Sicurezza

## Versioni seguite

Solo l'ultima versione pubblicata (la pagina su GitHub Pages e il ramo `main`).

## Segnalare una vulnerabilità

Non aprire una issue pubblica. Usa la segnalazione privata di GitHub: scheda **Security** del repository, **Report a vulnerability**. Indica come riprodurre il problema (per esempio il file DWG, DXF o PDF che lo provoca) e la versione usata.

CanaloCAD è un progetto personale e gratuito: le segnalazioni si esaminano appena possibile, di solito entro due settimane. Le correzioni vengono pubblicate nel ramo `main` e indicate nella storia dei commit.

## Cose da sapere

- I file importati (DWG, DXF, PDF) vengono letti nel browser. Importa solo file da fonti di cui ti fidi.
- I DWG e i PDF si leggono in un worker usato una volta sola per file, con un tempo massimo di 3 minuti e il pulsante Annulla: un file rovinato o costruito apposta non blocca la pagina durante la decodifica e non lascia niente in memoria per i file dopo. L'elaborazione delle entità e dei testi letti avviene ancora nella pagina.
- La pagina ha una Content Security Policy con `connect-src 'none'`, che vale anche per i worker dei DWG e dei PDF: blocca le richieste di rete degli script (fetch, XMLHttpRequest, WebSocket); immagini e manifest si caricano solo dallo stesso sito. La policy deve permettere gli script scritti nella pagina e `unsafe-eval` (serve a LibreDWG-web), quindi non è una protezione dall'esecuzione di codice, e non copre ogni via (per esempio aprire un altro indirizzo o WebRTC).
- LibreDWG-web 0.9.3 contiene GNU LibreDWG 0.14.8608: nei sorgenti mancano le correzioni di GHSA-w67w-f2fw-prvj, GHSA-w5cw-g5gp-p6vf e CVE-2026-111167 (controllo del 30 novembre 2026; le versioni fino alla 0.9.6 hanno gli stessi file di decodifica). Aprire DWG solo da fonti affidabili.
- La lettura dei DWG usa LibreDWG-web 0.9.3, incorporato nella pagina: le sue vulnerabilità vanno segnalate anche al suo progetto (https://github.com/mlightcad/libredwg-web) e a GNU LibreDWG.
- La lettura dei PDF usa pdf.js (Mozilla), incorporato nella pagina e aperto con `isEvalSupported: false`.
