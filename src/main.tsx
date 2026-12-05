import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Home from "./pages/Home";
import GameAdmin from "./pages/GameAdmin";
import Join from "./pages/Join";
import Lobby from "./pages/Lobby";
import GameEditor from "./pages/GameEditor";
import "./theme.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/new" element={<GameEditor />} />
        <Route path="/g/:handle/edit" element={<GameEditor />} />
        <Route path="/g/:handle" element={<GameAdmin />} />
        <Route path="/g/:handle/join" element={<Join />} />
        <Route path="/g/:handle/play" element={<Lobby />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);

