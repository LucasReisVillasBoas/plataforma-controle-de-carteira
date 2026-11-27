import { Link } from "react-router-dom";

const NotFound = () => {
  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 px-5 text-slate-900">
      <div className="text-center">
        <h1 className="text-3xl font-bold mb-4">Página não encontrada</h1>
        <Link to="/" className="text-blue-800 underline">Voltar à Plataforma Tua</Link>
      </div>
    </main>
  );
};

export default NotFound;
