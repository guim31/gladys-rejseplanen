// -----------------------------------------------------------------------------
// Texts sent from the container (feature names, action messages, widget
// contents, scene outputs), in the four languages of the Gladys interface.
// Entries are strings or functions of one parameter object. German says "du",
// Spanish "usted". Brand, line, stop and destination names never translate:
// they are shown as Rejseplanen writes them, in Danish.
// -----------------------------------------------------------------------------

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

// Feature names (frozen when the device is created, in the configured language).
export const NAMES = {
  en: {
    next: 'Next departure',
    following: 'Following departure',
    delay: 'Delay',
    line: 'Line and destination',
    platform: 'Track',
    cancelled: 'Cancelled departures',
  },
  fr: {
    next: 'Prochain départ',
    following: 'Départ suivant',
    delay: 'Retard',
    line: 'Ligne et destination',
    platform: 'Voie',
    cancelled: 'Départs supprimés',
  },
  de: {
    next: 'Nächste Abfahrt',
    following: 'Übernächste Abfahrt',
    delay: 'Verspätung',
    line: 'Linie und Ziel',
    platform: 'Gleis',
    cancelled: 'Ausfälle',
  },
  es: {
    next: 'Próxima salida',
    following: 'Salida siguiente',
    delay: 'Retraso',
    line: 'Línea y destino',
    platform: 'Vía',
    cancelled: 'Salidas canceladas',
  },
};

// Transport types (src/departures.js TYPE_CLASSES). S-tog, Metro and letbane
// are Danish names kept as such where they read well.
export const TYPE_NAMES = {
  en: {
    train: 'Train',
    s_tog: 'S-tog',
    metro: 'Metro',
    light_rail: 'Light rail',
    bus: 'Bus',
    ferry: 'Ferry',
    other: 'Other',
  },
  fr: {
    train: 'Train',
    s_tog: 'S-tog',
    metro: 'Métro',
    light_rail: 'Tramway',
    bus: 'Bus',
    ferry: 'Ferry',
    other: 'Autre',
  },
  de: {
    train: 'Zug',
    s_tog: 'S-Bahn',
    metro: 'Metro',
    light_rail: 'Stadtbahn',
    bus: 'Bus',
    ferry: 'Fähre',
    other: 'Sonstiges',
  },
  es: {
    train: 'Tren',
    s_tog: 'S-tog',
    metro: 'Metro',
    light_rail: 'Tren ligero',
    bus: 'Autobús',
    ferry: 'Ferry',
    other: 'Otro',
  },
};

export const TEXT = {
  en: {
    searchNeedText: 'Type a stop name, e.g. Nørreport.',
    searchNone: ({ query }) => `No stop matches "${query}".`,
    searchFound: ({ count }) => `${count} stop(s) found:`,
    searchHint: 'To watch one, copy its number (in brackets) into "Add a stop".',
    addUnknown: ({ query }) => `Rejseplanen knows no stop "${query}".`,
    addAmbiguous: 'Several stops match: use the number of the one you want.',
    addUnknownLines: ({ lines, available }) =>
      `Line(s) not served at this stop in the next 12 hours: ${lines}. Lines: ${available}.`,
    addUnknownDirection: ({ direction, available }) =>
      `No departure towards "${direction}" in the next 12 hours. Destinations: ${available}.`,
    added: ({ name }) => `${name} added.
Open the Discover tab to create its device.`,
    alreadyWatched: ({ name }) => `${name} is already watched with these filters.`,
    tooMany: ({ max }) => `You already watch ${max} stops, the maximum.`,
    removed: ({ name }) => `${name} is no longer watched. Delete its device in Gladys if you wish.`,
    removeUnknown: ({ query }) => `No watched stop matches "${query}".`,
    removeAmbiguous:
      'Several watched stops match: use the full name shown by "Show what is watched".',
    statusNone: 'No stop watched yet: use "Find a stop" then "Add a stop".',
    statusHeader: ({ count }) => `Watched stops: ${count}`,
    statusCreated: 'device created',
    statusNotCreated: 'device not created yet (Discover tab)',
    statusRefreshed: ({ age }) => `Last read from Rejseplanen: ${age} min ago.`,
    statusNeverRefreshed: 'Not read from Rejseplanen yet (only the created devices are read).',
    statusPaused: ({ time }) => `No departure soon: next read at ${time}.`,
    statusError: ({ error }) => `Last error: ${error}`,
    statusUsage: ({ count }) => `Requests this month: ${count} (free quota: 50,000).`,
    keyMissing: 'Enter your Rejseplanen API key (accessId) in the configuration.',
    keyRefused: 'Rejseplanen refuses the API key: check it in the configuration.',
    quota: ({ minutes }) =>
      `Rejseplanen quota reached: no request for ${minutes} min. Read less often or watch fewer stops.`,
    serviceDown: ({ error }) => `Rejseplanen cannot be reached (${error}). Try again in a moment.`,
    now: 'now',
    in: ({ minutes }) => `in ${minutes} min`,
    inTwo: ({ first, second }) => `in ${first} and ${second} min`,
    nowThen: ({ second }) => `now, then in ${second} min`,
    noDeparture: 'No departure announced',
    track: ({ track }) => `Track ${track}`,
    cancelled: 'Cancelled',
    delayedNote: ({ delay }) => ` (${delay} min late)`,
    sentence: ({ line, destination, stop, when }) =>
      `${line} to ${destination} at ${stop}: ${when}`,
    nothingAt: ({ stop }) => `${stop}: no departure announced.`,
    pickStop: 'Choose a stop in the widget settings.',
    loading: 'Departures are being read…',
    gone: 'This stop is no longer watched.',
    legend: 'Time · minutes · delay · track. Grey: timetable only.',
    unavailable: 'Departures not available yet, try again in a minute.',
  },
  fr: {
    searchNeedText: "Saisissez un nom d'arrêt, par exemple Nørreport.",
    searchNone: ({ query }) => `Aucun arrêt ne correspond à « ${query} ».`,
    searchFound: ({ count }) => `${count} arrêt(s) trouvé(s) :`,
    searchHint: 'Pour en suivre un, copiez son numéro (entre crochets) dans « Ajouter un arrêt ».',
    addUnknown: ({ query }) => `Rejseplanen ne connaît aucun arrêt « ${query} ».`,
    addAmbiguous: 'Plusieurs arrêts correspondent : utilisez le numéro de celui que vous voulez.',
    addUnknownLines: ({ lines, available }) =>
      `Ligne(s) absente(s) de cet arrêt dans les 12 heures : ${lines}. Lignes : ${available}.`,
    addUnknownDirection: ({ direction, available }) =>
      `Aucun départ vers « ${direction} » dans les 12 heures. Destinations : ${available}.`,
    added: ({ name }) => `${name} ajouté.
Ouvrez l'onglet Découverte pour créer son appareil.`,
    alreadyWatched: ({ name }) => `${name} est déjà suivi avec ces filtres.`,
    tooMany: ({ max }) => `Vous suivez déjà ${max} arrêts, le maximum.`,
    removed: ({ name }) =>
      `${name} n'est plus suivi. Supprimez son appareil dans Gladys si vous le souhaitez.`,
    removeUnknown: ({ query }) => `Aucun arrêt suivi ne correspond à « ${query} ».`,
    removeAmbiguous:
      'Plusieurs arrêts suivis correspondent : utilisez le nom complet affiché par « Voir ce qui est suivi ».',
    statusNone: 'Aucun arrêt suivi : utilisez « Chercher un arrêt » puis « Ajouter un arrêt ».',
    statusHeader: ({ count }) => `Arrêts suivis : ${count}`,
    statusCreated: 'appareil créé',
    statusNotCreated: 'appareil pas encore créé (onglet Découverte)',
    statusRefreshed: ({ age }) => `Dernière lecture de Rejseplanen : il y a ${age} min.`,
    statusNeverRefreshed: 'Pas encore lu chez Rejseplanen (seuls les appareils créés sont lus).',
    statusPaused: ({ time }) => `Aucun départ proche : prochaine lecture à ${time}.`,
    statusError: ({ error }) => `Dernière erreur : ${error}`,
    statusUsage: ({ count }) => `Requêtes ce mois-ci : ${count} (quota gratuit : 50 000).`,
    keyMissing: 'Saisissez votre clé API Rejseplanen (accessId) dans la configuration.',
    keyRefused: 'Rejseplanen refuse la clé API : vérifiez-la dans la configuration.',
    quota: ({ minutes }) =>
      `Quota Rejseplanen atteint : aucune requête pendant ${minutes} min. Lisez moins souvent ou suivez moins d'arrêts.`,
    serviceDown: ({ error }) =>
      `Rejseplanen est injoignable (${error}). Réessayez dans un instant.`,
    now: 'maintenant',
    in: ({ minutes }) => `dans ${minutes} min`,
    inTwo: ({ first, second }) => `dans ${first} et ${second} min`,
    nowThen: ({ second }) => `maintenant, puis dans ${second} min`,
    noDeparture: 'Aucun départ annoncé',
    track: ({ track }) => `Voie ${track}`,
    cancelled: 'Supprimé',
    delayedNote: ({ delay }) => ` (${delay} min de retard)`,
    sentence: ({ line, destination, stop, when }) =>
      `${line} vers ${destination} à ${stop} : ${when}`,
    nothingAt: ({ stop }) => `${stop} : aucun départ annoncé.`,
    pickStop: 'Choisissez un arrêt dans les réglages du widget.',
    loading: 'Lecture des départs en cours…',
    gone: "Cet arrêt n'est plus suivi.",
    legend: 'Heure · minutes · retard · voie. Gris : horaire théorique.',
    unavailable: 'Départs pas encore disponibles, réessayez dans une minute.',
  },
  de: {
    searchNeedText: 'Gib den Namen einer Haltestelle ein, z. B. Nørreport.',
    searchNone: ({ query }) => `Keine Haltestelle passt zu „${query}“.`,
    searchFound: ({ count }) => `${count} Haltestelle(n) gefunden:`,
    searchHint:
      'Um eine zu verfolgen, kopiere ihre Nummer (in Klammern) in „Haltestelle hinzufügen“.',
    addUnknown: ({ query }) => `Rejseplanen kennt keine Haltestelle „${query}“.`,
    addAmbiguous: 'Mehrere Haltestellen passen: nimm die Nummer der gewünschten.',
    addUnknownLines: ({ lines, available }) =>
      `Linie(n) hier in den nächsten 12 Stunden nicht bedient: ${lines}. Linien: ${available}.`,
    addUnknownDirection: ({ direction, available }) =>
      `Keine Abfahrt Richtung „${direction}“ in den nächsten 12 Stunden. Ziele: ${available}.`,
    added: ({ name }) => `${name} hinzugefügt.
Öffne den Tab „Entdecken“, um das Gerät anzulegen.`,
    alreadyWatched: ({ name }) => `${name} wird mit diesen Filtern schon verfolgt.`,
    tooMany: ({ max }) => `Du verfolgst schon ${max} Haltestellen, das Maximum.`,
    removed: ({ name }) =>
      `${name} wird nicht mehr verfolgt. Lösche das Gerät in Gladys, wenn du willst.`,
    removeUnknown: ({ query }) => `Keine verfolgte Haltestelle passt zu „${query}“.`,
    removeAmbiguous:
      'Mehrere verfolgte Haltestellen passen: nimm den vollen Namen aus „Verfolgte anzeigen“.',
    statusNone:
      'Noch keine Haltestelle: nutze „Haltestelle suchen“, dann „Haltestelle hinzufügen“.',
    statusHeader: ({ count }) => `Verfolgte Haltestellen: ${count}`,
    statusCreated: 'Gerät angelegt',
    statusNotCreated: 'Gerät noch nicht angelegt (Tab „Entdecken“)',
    statusRefreshed: ({ age }) => `Zuletzt bei Rejseplanen gelesen: vor ${age} Min.`,
    statusNeverRefreshed:
      'Noch nicht bei Rejseplanen gelesen (nur angelegte Geräte werden gelesen).',
    statusPaused: ({ time }) => `Bald keine Abfahrt: nächstes Lesen um ${time}.`,
    statusError: ({ error }) => `Letzter Fehler: ${error}`,
    statusUsage: ({ count }) =>
      `Anfragen in diesem Monat: ${count} (kostenloses Kontingent: 50.000).`,
    keyMissing: 'Gib deinen Rejseplanen-API-Schlüssel (accessId) in der Konfiguration ein.',
    keyRefused: 'Rejseplanen lehnt den API-Schlüssel ab: prüfe ihn in der Konfiguration.',
    quota: ({ minutes }) =>
      `Rejseplanen-Kontingent erreicht: ${minutes} Min. keine Anfrage. Lies seltener oder verfolge weniger Haltestellen.`,
    serviceDown: ({ error }) =>
      `Rejseplanen ist nicht erreichbar (${error}). Versuch es gleich noch einmal.`,
    now: 'jetzt',
    in: ({ minutes }) => `in ${minutes} Min.`,
    inTwo: ({ first, second }) => `in ${first} und ${second} Min.`,
    nowThen: ({ second }) => `jetzt, dann in ${second} Min.`,
    noDeparture: 'Keine Abfahrt angekündigt',
    track: ({ track }) => `Gleis ${track}`,
    cancelled: 'Fällt aus',
    delayedNote: ({ delay }) => ` (${delay} Min. Verspätung)`,
    sentence: ({ line, destination, stop, when }) =>
      `${line} nach ${destination} ab ${stop}: ${when}`,
    nothingAt: ({ stop }) => `${stop}: keine Abfahrt angekündigt.`,
    pickStop: 'Wähle eine Haltestelle in den Widget-Einstellungen.',
    loading: 'Abfahrten werden gelesen…',
    gone: 'Diese Haltestelle wird nicht mehr verfolgt.',
    legend: 'Uhrzeit · Minuten · Verspätung · Gleis. Grau: nur Fahrplan.',
    unavailable: 'Abfahrten noch nicht verfügbar, versuch es in einer Minute.',
  },
  es: {
    searchNeedText: 'Escriba el nombre de una parada, por ejemplo Nørreport.',
    searchNone: ({ query }) => `Ninguna parada coincide con «${query}».`,
    searchFound: ({ count }) => `${count} parada(s) encontrada(s):`,
    searchHint: 'Para seguir una, copie su número (entre corchetes) en «Añadir una parada».',
    addUnknown: ({ query }) => `Rejseplanen no conoce ninguna parada «${query}».`,
    addAmbiguous: 'Varias paradas coinciden: use el número de la que desea.',
    addUnknownLines: ({ lines, available }) =>
      `Línea(s) sin servicio en esta parada en las próximas 12 horas: ${lines}. Líneas: ${available}.`,
    addUnknownDirection: ({ direction, available }) =>
      `Ninguna salida hacia «${direction}» en las próximas 12 horas. Destinos: ${available}.`,
    added: ({ name }) => `${name} añadida.
Abra la pestaña Descubrir para crear su dispositivo.`,
    alreadyWatched: ({ name }) => `${name} ya se sigue con estos filtros.`,
    tooMany: ({ max }) => `Ya sigue ${max} paradas, el máximo.`,
    removed: ({ name }) => `${name} ya no se sigue. Elimine su dispositivo en Gladys si lo desea.`,
    removeUnknown: ({ query }) => `Ninguna parada seguida coincide con «${query}».`,
    removeAmbiguous:
      'Varias paradas seguidas coinciden: use el nombre completo que muestra «Ver lo que se sigue».',
    statusNone: 'Ninguna parada seguida: use «Buscar una parada» y luego «Añadir una parada».',
    statusHeader: ({ count }) => `Paradas seguidas: ${count}`,
    statusCreated: 'dispositivo creado',
    statusNotCreated: 'dispositivo aún no creado (pestaña Descubrir)',
    statusRefreshed: ({ age }) => `Última lectura de Rejseplanen: hace ${age} min.`,
    statusNeverRefreshed: 'Aún no leído en Rejseplanen (solo se leen los dispositivos creados).',
    statusPaused: ({ time }) => `Ninguna salida próxima: siguiente lectura a las ${time}.`,
    statusError: ({ error }) => `Último error: ${error}`,
    statusUsage: ({ count }) => `Peticiones este mes: ${count} (cuota gratuita: 50.000).`,
    keyMissing: 'Introduzca su clave API de Rejseplanen (accessId) en la configuración.',
    keyRefused: 'Rejseplanen rechaza la clave API: compruébela en la configuración.',
    quota: ({ minutes }) =>
      `Cuota de Rejseplanen alcanzada: ninguna petición durante ${minutes} min. Lea con menos frecuencia o siga menos paradas.`,
    serviceDown: ({ error }) =>
      `No se puede contactar con Rejseplanen (${error}). Vuelva a intentarlo en un momento.`,
    now: 'ahora',
    in: ({ minutes }) => `en ${minutes} min`,
    inTwo: ({ first, second }) => `en ${first} y ${second} min`,
    nowThen: ({ second }) => `ahora, y luego en ${second} min`,
    noDeparture: 'Ninguna salida anunciada',
    track: ({ track }) => `Vía ${track}`,
    cancelled: 'Cancelado',
    delayedNote: ({ delay }) => ` (${delay} min de retraso)`,
    sentence: ({ line, destination, stop, when }) =>
      `${line} hacia ${destination} en ${stop}: ${when}`,
    nothingAt: ({ stop }) => `${stop}: ninguna salida anunciada.`,
    pickStop: 'Elija una parada en los ajustes del widget.',
    loading: 'Leyendo las salidas…',
    gone: 'Esta parada ya no se sigue.',
    legend: 'Hora · minutos · retraso · vía. Gris: solo horario teórico.',
    unavailable: 'Salidas aún no disponibles, vuelva a intentarlo en un minuto.',
  },
};

/** A text of `table` in `language` (English when missing), rendered with `params`. */
export function say(table, language, key, params = {}) {
  const entry = table[language]?.[key] ?? table.en[key];
  return typeof entry === 'function' ? entry(params) : entry;
}

/** Every language of a text: a multi-language action message. */
export function sayAll(table, key, params = {}) {
  return Object.fromEntries(
    Object.keys(table).map((lang) => [lang, say(table, lang, key, params)]),
  );
}

/** The name of a transport type ("bus" → "Bus"), the raw type when unknown. */
export function typeName(type, language) {
  return (TYPE_NAMES[language] ?? TYPE_NAMES.en)[type] ?? String(type ?? '');
}
