import "server-only";

import { env, isRelanceWhatsAppConfigured } from "@/config";

/**
 * Transmission d'une nouvelle demande au serveur de relance WhatsApp.
 *
 * Ce serveur (hors Vercel) cree un groupe WhatsApp « prénom x bien » avec le
 * commercial du bien, envoie le premier message puis les relances. Il ne suit
 * que les biens qu'il connait, par leur slug : une demande pour un autre bien
 * est ignoree de son cote, sans erreur.
 *
 * Meme regle que l'accuse et l'alerte : apres la reponse, jamais bloquant, et
 * ses erreurs restent ici. Ni l'adresse, ni la cle, ni les coordonnees ne sont
 * journalisees.
 */

const DELAI_MS = 6000;

export interface DemandeRelance {
  slug: string;
  langue: "fr" | "en";
  firstName: string | null | undefined;
  phone: string | null | undefined;
  email: string | null | undefined;
}

export function construireChargeRelance(d: DemandeRelance) {
  return {
    leads: [
      {
        prenom: (d.firstName ?? "").trim(),
        phone_number: (d.phone ?? "").trim(),
        email: (d.email ?? "").trim(),
        bien: d.slug,
        lang: d.langue,
      },
    ],
  };
}

export interface ResultatRelance {
  envoye: boolean;
  raison?: "non_configure" | "sans_telephone" | "refus" | "injoignable";
  status?: number;
}

export async function transmettreALaRelance(
  d: DemandeRelance,
  faire: typeof fetch = fetch,
  source: Parameters<typeof isRelanceWhatsAppConfigured>[0] = env,
): Promise<ResultatRelance> {
  if (!isRelanceWhatsAppConfigured(source)) return { envoye: false, raison: "non_configure" };
  if (!d.phone || !d.phone.trim()) return { envoye: false, raison: "sans_telephone" };
  try {
    const res = await faire(source.RELANCE_WHATSAPP_URL as string, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Cle": source.RELANCE_WHATSAPP_CLE as string,
      },
      body: JSON.stringify(construireChargeRelance(d)),
      signal: AbortSignal.timeout(DELAI_MS),
    });
    return res.ok ? { envoye: true } : { envoye: false, raison: "refus", status: res.status };
  } catch {
    return { envoye: false, raison: "injoignable" };
  }
}
