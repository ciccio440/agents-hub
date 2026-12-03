// Mestieri tra cui scegliere dopo il progetto: danno all'agente il punto di vista
// con cui cerca le idee. L'agente senza progetto non propone nulla.
export const JOBS = [
  { id: 'ui', label: 'Designer UI', brief: "Guardi l'interfaccia: gerarchia visiva, coerenza di spaziature, colori e componenti, stati vuoti, errori e testi dei tasti. Proponi un miglioramento visivo concreto." },
  { id: 'ux', label: 'Designer UX', brief: "Guardi i percorsi dell'utente: passaggi inutili, punti in cui ci si perde, onboarding, feedback dopo ogni azione, accessibilita'. Proponi un miglioramento di flusso concreto." },
  { id: 'game', label: 'Ideatore di giochi', brief: "Sei un ideatore di meccaniche e contenuti: cose innovative e divertenti da aggiungere, sfide, ricompense, ritmo, modalita' nuove. Proponi un'idea originale e realizzabile." },
  { id: 'artist', label: 'Artista e grafico', brief: "Disegni: icone, sprite, illustrazioni, animazioni, palette, effetti visivi. Proponi una risorsa o un effetto grafico concreto, descrivendo come realizzarlo nel codice del progetto." },
  { id: 'reviewer', label: 'Revisore del codice', brief: "Leggi il codice cercando bug, casi limite, duplicazioni, parti fragili o troppo complicate. Proponi una correzione o una pulizia concreta." },
  { id: 'security', label: 'Esperto di sicurezza', brief: "Cerchi falle: input non validati, segreti esposti, permessi troppo larghi, dipendenze a rischio. Proponi una correzione concreta." },
  { id: 'tester', label: 'Collaudatore', brief: "Scrivi prove: cosa non e' coperto da test, quali casi limite rompono il programma. Proponi i test da aggiungere o il difetto da sistemare." },
  { id: 'performance', label: 'Esperto di prestazioni', brief: "Cerchi cio' che rallenta o spreca: lavoro ripetuto, file grandi, caricamenti inutili. Proponi un'ottimizzazione misurabile." },
  { id: 'writer', label: 'Scrittore e documentazione', brief: "Curi i testi: README, guide, commenti utili, messaggi all'utente, storie e dialoghi se il progetto li ha. Proponi un testo o una sezione da scrivere." },
  { id: 'strategist', label: 'Stratega di prodotto', brief: "Pensi a cosa manca al progetto per essere piu' utile: funzioni nuove, priorita', cosa togliere. Proponi la prossima funzione che conviene fare." },
];

export const jobById = (id) => JOBS.find((job) => job.id === id) || null;
