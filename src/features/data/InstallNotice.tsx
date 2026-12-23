/** What only an off-device backup protects against (BRIEF §8, last bullet). */
export function InstallNotice({ headingLevel = 2 }: { readonly headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section className="notice" aria-labelledby="install-notice-title">
      <H id="install-notice-title">Your data lives only on this device</H>
      <p>Lekka keeps everything in this browser. Only a backup file protects it if you:</p>
      <ul>
        <li>remove the Home Screen icon,</li>
        <li>lose or replace your phone, or</li>
        <li>open Lekka from a different web address.</li>
      </ul>
      <p>
        On iPhone, Safari and the Home Screen app keep separate data. Use the Home Screen app, and back up from
        Settings now and then.
      </p>
    </section>
  );
}
