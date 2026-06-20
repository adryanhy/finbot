export default function Home() {
  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-950">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-white mb-2">FinBot</h1>
        <p className="text-zinc-400 text-lg">
          Assistente financeiro pessoal via Telegram
        </p>
        <p className="text-zinc-500 text-sm mt-4">
          Bot ativo — envie mensagens no Telegram para registrar transações.
        </p>
      </div>
    </div>
  );
}
