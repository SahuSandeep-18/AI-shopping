export const metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <main style={{ maxWidth: 720, margin: "40px auto", padding: "0 16px", lineHeight: 1.7 }}>
      <h1 style={{ fontSize: 28, fontWeight: 600 }}>Privacy Policy</h1>
      <p>When you email our support address, we receive your name, email address, subject and message.</p>
      <p>We use this information only to answer your support requests. We do not sell it.</p>
      <p>Our support tool reads emails from our own Gmail account and uses the Gmail API to send replies. It does not access your Google account.</p>
      <p>Messages are stored in our database, using hosting, database and email providers.</p>
      <p>To ask for a copy or deletion of your data, email trial.1digittechnology@gmail.com.</p>
    </main>
  );
}
