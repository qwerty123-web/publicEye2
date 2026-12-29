/* Places, auto stands and road distances. Positions: OpenStreetMap contributors (ODbL).
   Road km: OSRM on OpenStreetMap data, 29 Dec 2026. Shivappa Nayaka Circle is not on that map, so its position is approximate. */
(function (g) {
  const P = (id, en, kn, lat, lng, outside) => ({ id, en, kn, lat, lng, outside: !!outside });
  const places = [
    P('bus-stand', 'City Bus Stand (KSRTC)', 'ನಗರ ಬಸ್ ನಿಲ್ದಾಣ (KSRTC)', 13.92899, 75.56806),
    P('railway', 'Railway Station', 'ರೈಲು ನಿಲ್ದಾಣ', 13.94376, 75.58358),
    P('nayaka-circle', 'Shivappa Nayaka Circle', 'ಶಿವಪ್ಪ ನಾಯಕ ವೃತ್ತ', 13.92930, 75.57490),
    P('gandhi-bazar', 'Gandhi Bazar', 'ಗಾಂಧಿ ಬಜಾರ್', 13.92675, 75.57636),
    P('mcgann', 'McGann Hospital', 'ಮೆಗ್ಗಾನ್ ಆಸ್ಪತ್ರೆ', 13.93478, 75.56480),
    P('palace', 'Shivappa Nayaka Palace', 'ಶಿವಪ್ಪ ನಾಯಕ ಅರಮನೆ', 13.92795, 75.58329),
    P('sahyadri', 'Sahyadri College', 'ಸಹ್ಯಾದ್ರಿ ಕಾಲೇಜು', 13.91855, 75.59316),
    P('jnnce', 'JNN College of Engineering', 'ಜೆಎನ್ಎನ್ ಇಂಜಿನಿಯರಿಂಗ್ ಕಾಲೇಜು', 13.96598, 75.57877),
    P('vinobanagar', 'Vinobanagar', 'ವಿನೋಬನಗರ', 13.94917, 75.55924),
    P('gopala', 'Gopala', 'ಗೋಪಾಳ', 13.93408, 75.54802),
    P('airport', 'Shivamogga Airport', 'ಶಿವಮೊಗ್ಗ ವಿಮಾನ ನಿಲ್ದಾಣ', 13.85782, 75.61963, true),
    P('lion-safari', 'Tyavarekoppa Lion Safari', 'ತ್ಯಾವರೆಕೊಪ್ಪ ಸಿಂಹಧಾಮ', 13.96981, 75.48847, true),
    P('sakrebailu', 'Sakrebailu Elephant Camp', 'ಸಕ್ರೆಬೈಲು ಆನೆ ಬಿಡಾರ', 13.84085, 75.51474, true),
    P('kuvempu', 'Kuvempu University', 'ಕುವೆಂಪು ವಿಶ್ವವಿದ್ಯಾಲಯ', 13.73271, 75.62820, true),
  ];
  const stands = [
    { id: 'S1', place: 'bus-stand', prepaid: true }, { id: 'S2', place: 'railway', prepaid: true },
    { id: 'S3', place: 'nayaka-circle', prepaid: true }, { id: 'S4', place: 'mcgann' },
    { id: 'S5', place: 'vinobanagar' }, { id: 'S6', place: 'gopala' },
  ].map(s => { const p = places.find(x => x.id === s.place); return { ...s, en: p.en, kn: p.kn, lat: p.lat, lng: p.lng }; });
  /* Road km from a to b as "a|b". One-way streets make the way back differ. Missing pairs are estimated. */
  const roads = {
    'bus-stand|railway': 3.0, 'bus-stand|nayaka-circle': 1.1, 'bus-stand|gandhi-bazar': 1.3, 'bus-stand|mcgann': 1.3, 'bus-stand|palace': 2.5, 'bus-stand|sahyadri': 4.6, 'bus-stand|jnnce': 5.4, 'bus-stand|vinobanagar': 3.9, 'bus-stand|gopala': 3.0, 'bus-stand|airport': 14.9, 'bus-stand|lion-safari': 10.3, 'bus-stand|sakrebailu': 14.1, 'bus-stand|kuvempu': 27.7,
    'railway|bus-stand': 3.3, 'railway|nayaka-circle': 2.3, 'railway|gandhi-bazar': 2.5, 'railway|mcgann': 2.6, 'railway|palace': 2.2, 'railway|sahyadri': 3.7, 'railway|jnnce': 4.2, 'railway|vinobanagar': 3.6, 'railway|gopala': 5.0, 'railway|airport': 14.1, 'railway|lion-safari': 12.7, 'railway|sakrebailu': 16.2, 'railway|kuvempu': 26.8,
    'nayaka-circle|bus-stand': 1.3, 'nayaka-circle|railway': 2.3, 'nayaka-circle|gandhi-bazar': 0.6, 'nayaka-circle|mcgann': 1.5, 'nayaka-circle|palace': 1.8, 'nayaka-circle|sahyadri': 3.9, 'nayaka-circle|jnnce': 4.7, 'nayaka-circle|vinobanagar': 3.2, 'nayaka-circle|gopala': 4.0, 'nayaka-circle|airport': 14.2, 'nayaka-circle|lion-safari': 12.3, 'nayaka-circle|sakrebailu': 14.2, 'nayaka-circle|kuvempu': 26.9,
    'gandhi-bazar|bus-stand': 1.7, 'gandhi-bazar|railway': 2.9, 'gandhi-bazar|nayaka-circle': 0.7, 'gandhi-bazar|mcgann': 2.2, 'gandhi-bazar|palace': 1.2, 'gandhi-bazar|sahyadri': 3.9, 'gandhi-bazar|jnnce': 5.3, 'gandhi-bazar|vinobanagar': 3.8, 'gandhi-bazar|gopala': 4.7, 'gandhi-bazar|airport': 14.3, 'gandhi-bazar|lion-safari': 12.9, 'gandhi-bazar|sakrebailu': 14.3, 'gandhi-bazar|kuvempu': 27.0,
    'mcgann|bus-stand': 2.1, 'mcgann|railway': 2.7, 'mcgann|nayaka-circle': 1.7, 'mcgann|gandhi-bazar': 1.9, 'mcgann|palace': 2.8, 'mcgann|sahyadri': 5.7, 'mcgann|jnnce': 5.0, 'mcgann|vinobanagar': 3.0, 'mcgann|gopala': 3.2, 'mcgann|airport': 16.1, 'mcgann|lion-safari': 10.5, 'mcgann|sakrebailu': 15.0, 'mcgann|kuvempu': 28.8,
    'palace|bus-stand': 2.5, 'palace|railway': 2.3, 'palace|nayaka-circle': 1.3, 'palace|gandhi-bazar': 1.5, 'palace|mcgann': 2.8, 'palace|sahyadri': 2.9, 'palace|jnnce': 5.2, 'palace|vinobanagar': 4.4, 'palace|gopala': 5.3, 'palace|airport': 13.3, 'palace|lion-safari': 13.5, 'palace|sakrebailu': 14.7, 'palace|kuvempu': 26.0,
    'sahyadri|bus-stand': 4.9, 'sahyadri|railway': 3.7, 'sahyadri|nayaka-circle': 3.7, 'sahyadri|gandhi-bazar': 3.9, 'sahyadri|mcgann': 5.1, 'sahyadri|palace': 2.9, 'sahyadri|jnnce': 7.3, 'sahyadri|vinobanagar': 6.7, 'sahyadri|gopala': 7.6, 'sahyadri|airport': 11.8, 'sahyadri|lion-safari': 15.8, 'sahyadri|sakrebailu': 17.8, 'sahyadri|kuvempu': 24.5,
    'jnnce|bus-stand': 5.8, 'jnnce|railway': 3.7, 'jnnce|nayaka-circle': 4.8, 'jnnce|gandhi-bazar': 5.0, 'jnnce|mcgann': 4.9, 'jnnce|palace': 5.1, 'jnnce|sahyadri': 7.4, 'jnnce|vinobanagar': 4.6, 'jnnce|gopala': 7.5, 'jnnce|airport': 17.7, 'jnnce|lion-safari': 13.7, 'jnnce|sakrebailu': 18.7, 'jnnce|kuvempu': 30.4,
    'vinobanagar|bus-stand': 4.4, 'vinobanagar|railway': 3.2, 'vinobanagar|nayaka-circle': 3.4, 'vinobanagar|gandhi-bazar': 3.6, 'vinobanagar|mcgann': 2.4, 'vinobanagar|palace': 4.5, 'vinobanagar|sahyadri': 6.8, 'vinobanagar|jnnce': 4.7, 'vinobanagar|gopala': 3.1, 'vinobanagar|airport': 17.2, 'vinobanagar|lion-safari': 9.6, 'vinobanagar|sakrebailu': 17.3, 'vinobanagar|kuvempu': 29.9,
    'gopala|bus-stand': 3.9, 'gopala|railway': 6.0, 'gopala|nayaka-circle': 3.8, 'gopala|gandhi-bazar': 4.0, 'gopala|mcgann': 2.3, 'gopala|palace': 5.2, 'gopala|sahyadri': 8.2, 'gopala|jnnce': 7.5, 'gopala|vinobanagar': 3.2, 'gopala|airport': 18.6, 'gopala|lion-safari': 8.4, 'gopala|sakrebailu': 15.7, 'gopala|kuvempu': 31.3,
    'airport|bus-stand': 15.3, 'airport|railway': 14.1, 'airport|nayaka-circle': 14.0, 'airport|gandhi-bazar': 14.3, 'airport|mcgann': 15.5, 'airport|palace': 13.3, 'airport|sahyadri': 11.0, 'airport|jnnce': 17.7, 'airport|vinobanagar': 17.0, 'airport|gopala': 18.0, 'airport|lion-safari': 26.1, 'airport|sakrebailu': 15.7, 'airport|kuvempu': 18.0,
    'lion-safari|bus-stand': 12.1, 'lion-safari|railway': 13.1, 'lion-safari|nayaka-circle': 13.3, 'lion-safari|gandhi-bazar': 13.6, 'lion-safari|mcgann': 10.5, 'lion-safari|palace': 14.5, 'lion-safari|sahyadri': 16.8, 'lion-safari|jnnce': 14.6, 'lion-safari|vinobanagar': 10.4, 'lion-safari|gopala': 9.4, 'lion-safari|airport': 27.1, 'lion-safari|sakrebailu': 24.9, 'lion-safari|kuvempu': 39.8,
    'sakrebailu|bus-stand': 13.9, 'sakrebailu|railway': 16.4, 'sakrebailu|nayaka-circle': 14.4, 'sakrebailu|gandhi-bazar': 14.6, 'sakrebailu|mcgann': 15.1, 'sakrebailu|palace': 14.7, 'sakrebailu|sahyadri': 16.3, 'sakrebailu|jnnce': 18.7, 'sakrebailu|vinobanagar': 17.2, 'sakrebailu|gopala': 15.7, 'sakrebailu|airport': 15.8, 'sakrebailu|lion-safari': 24.0, 'sakrebailu|kuvempu': 27.9,
    'kuvempu|bus-stand': 28.0, 'kuvempu|railway': 26.8, 'kuvempu|nayaka-circle': 26.8, 'kuvempu|gandhi-bazar': 27.0, 'kuvempu|mcgann': 28.3, 'kuvempu|palace': 26.0, 'kuvempu|sahyadri': 23.7, 'kuvempu|jnnce': 30.4, 'kuvempu|vinobanagar': 29.8, 'kuvempu|gopala': 30.8, 'kuvempu|airport': 18.0, 'kuvempu|lion-safari': 38.9, 'kuvempu|sakrebailu': 27.9,
  };
  /* Places whose position is a best guess: their distances show "(about)". */
  const rough = ['nayaka-circle'];
  const data = { places, stands, roads, rough, checked: false };
  if (typeof module === 'object' && module.exports) module.exports = data; else g.PLACES = data;
})(typeof self !== 'undefined' ? self : this);
