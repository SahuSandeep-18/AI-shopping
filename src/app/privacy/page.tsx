export const metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <main style={{ maxWidth: 720, margin: "40px auto", padding: "0 16px", lineHeight: 1.7 }}>
      <h1 style={{ fontSize: 28, fontWeight: 600 }}>Privacy Policy</h1>
      <p>Last updated: 31 December 2026</p>

      <h2 style={{ fontSize: 20, marginTop: 24 }}>What we collect</h2>
      <p>When you email our support address, we receive your name, email address, subject and message.</p>

      <h2 style={{ fontSize: 20, marginTop: 24 }}>How we use it</h2>
      <p>We use this information only to read and answer your support requests. We do not sell it.</p>

      <h2 style={{ fontSize: 20, marginTop: 24 }}>Google account access</h2>
      <p>Our support tool reads emails from a dedicated label in our own Gmail account and uses the Gmail API to send our replies. It does not access your Google account.</p>

      <h2 style={{ fontSize: 20, marginTop: 24 }}>Storage and service providers</h2>
      <p>Messages are stored in our database. We rely on hosting, database and email providers to run this service.</p>

      <h2 style={{ fontSize: 20, marginTop: 24 }}>Deletion and contact</h2>
      <p>To ask for a copy or deletion of your data, email trial.1digittechnology@gmail.com.</p>
    </main>
  );
}
