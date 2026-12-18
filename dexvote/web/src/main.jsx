import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { setupEmbed } from "./embed.js";
import "./styles.css";

if (setupEmbed()) createRoot(document.getElementById("root")).render(<App />);
