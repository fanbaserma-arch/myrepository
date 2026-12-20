import { ListChecks, ExternalLink, Clock, ShieldAlert } from 'lucide-react';

export default function DocsTab() {
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Documentatie</h2>

      <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2">
        <h3 className="font-medium text-slate-900 dark:text-white flex items-center gap-2">
          <ListChecks className="h-4 w-4 text-slate-400" />
          Zo werkt de keten
        </h3>
        <ol className="list-decimal list-inside space-y-1 text-sm text-slate-700 dark:text-slate-300">
          <li>Draai dit paneel (de Studio) en configureer je Supabase-gegevens onder Instellingen.</li>
          <li>Maak een video aan via Nieuwe video, met personages, stijl en modus.</li>
          <li>De worker in je Colab-notebook maakt een plan; je keurt het plan goed in Jobs.</li>
          <li>De worker genereert de video; de voortgang verschijnt in Jobs.</li>
          <li>De kant-en-klare video verschijnt in Jobs, met downloadlink en (indien gekoppeld) YouTube-uploads.</li>
        </ol>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          De Colab-notebook moet openstaan en draaien om jobs te verwerken.
        </p>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2">
        <h3 className="font-medium text-slate-900 dark:text-white flex items-center gap-2">
          <Clock className="h-4 w-4 text-slate-400" />
          Eerlijke verwachtingen
        </h3>
        <ul className="list-disc list-inside space-y-1 text-sm text-slate-700 dark:text-slate-300">
          <li>Een video van 8 minuten kan veel langer duren om te genereren dan de speelduur.</li>
          <li>Gratis GPU-beschikbaarheid (Colab) is niet gegarandeerd; sessies kunnen stoppen.</li>
          <li>Niet ieder model ondersteunt iedere resolutie of beeldverhouding.</li>
          <li>Langere scènes (boven 12 seconden) kunnen minder stabiel worden.</li>
          <li>Autopilot doet voorstellen op basis van jouw kanaaldata — geen garantie voor viral.</li>
        </ul>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2">
        <h3 className="font-medium text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-slate-400" />
          Wat deze Studio níet doet
        </h3>
        <ul className="list-disc list-inside space-y-1 text-sm text-slate-700 dark:text-slate-300">
          <li>De Studio voert zelf geen AI-generatie uit in je browser; dat gebeurt in de worker.</li>
          <li>Er zijn geen betaalde API's, credits of abonnementen nodig; alles draait op gratis middelen.</li>
          <li>Je YouTube-token staat in de Colab Secrets en komt nooit in deze website.</li>
        </ul>
        <a
          href="https://research.google.com/colaboratory/faq.html"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400 hover:underline"
        >
          <ExternalLink className="h-4 w-4" />
          Meer over gratis Colab-gebruik
        </a>
      </section>
    </div>
  );
}
