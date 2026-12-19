import { DEFAULT_CHANNELS, initializeDatabase } from "@/db/bootstrap";

async function main() {
  await initializeDatabase();
  const names = DEFAULT_CHANNELS.map(channel => `#${channel.name}`).join(", ");
  console.log(`Database ready. Ensured default channels: ${names}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
