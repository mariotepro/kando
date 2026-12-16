---
name: Kando
description: Kanban personal sobre papel claro
colors:
  ink: "#0e1116"
  ink-2: "#56606e"
  line: "#dfe3e9"
  line-strong: "#c5ccd6"
  paper: "#f4f6f8"
  paper-2: "#eef1f4"
  surface: "#ffffff"
  surface-sub: "#fbfcfd"
  blue: "#126ed3"
  danger: "#b3261e"
  success: "#256b29"
  warning: "#855400"
typography:
  display:
    fontFamily: "Sentient, Georgia, serif"
    fontSize: "38px"
    fontWeight: 400
    lineHeight: 1.15
  title:
    fontFamily: "Sentient, Georgia, serif"
    fontSize: "19px"
    fontWeight: 500
    lineHeight: 1.2
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 450
    lineHeight: 1.45
  data:
    fontFamily: "Space Mono, ui-monospace, monospace"
    fontSize: "11px"
rounded:
  card: "8px"
  control: "10px"
  popover: "12px"
  modal: "14px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
  task-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
---

# Design System: Kando

## Overview

Una hoja de papel con tareas encima. Dos temas sobre los mismos tokens: claro (papel) y oscuro (neutros de Jira). El contenido manda: el nombre del tablero arriba, las columnas sin caja, y todo el cromo reunido en un dock flotante abajo.

## Colors

- **Tinta** (`ink`, `ink-2`): texto y la acción principal (`+ Crear`, Guardar). El botón principal es negro, no azul.
- **Azul** (`blue`): solo foco, pestaña activa, enlaces y estados de arrastre.
- **Semánticos**: `danger` para vencidas y borrar, `warning` para lo que vence hoy, `success` para subtareas completadas.
- **Oscuro**: `html[data-theme='dark']` solo remapea tokens. Azul `#579dff` para la acción principal y el foco, morado `#9f8fef` para selección, pestaña activa y arrastre (`--select`). Sin brillos ni degradados.
- **Color de etiqueta**: vive en la franja izquierda de la tarjeta (mezclado al 78% con tinta para aguantar sobre blanco) y en puntos/muestras. Nunca como color de texto.

## Typography

- **Sentient**: nombre del tablero, títulos de columna, títulos de modal y páginas.
- **Inter**: todo lo demás.
- **Space Mono**: únicamente fechas, contadores y versión.

## Layout

- Escritorio: columnas de 264–400px (ajustables en modo edición), dock centrado a 18px del borde inferior.
- Móvil (≤640px): una columna por pantalla, dock a lo ancho abajo, filtros en un panel sobre el dock, modales como hoja inferior. Objetivos táctiles de 44px.
- Tarjetas separadas 12px, subtareas 5px y sangradas 24px.

## Elevation & Depth

Plano. Las tarjetas se separan con una línea de 1px. Sombra solo en lo que flota: dock (`--shadow`), popovers, modales y la tarjeta arrastrada (`--shadow-pop`).

## Shapes

Tarjetas 8px, controles 10px, popovers 12px, modales 14px. La franja de etiqueta es recta: se pinta en el `background` y el radio la recorta (no usar `border-left`).

## Components

Web: tokens y componentes en `src/main/resources/static/css/main.css`, una sola capa. iOS: los mismos tokens en `ios/Kando/Theme.swift`, resueltos según la apariencia del sistema; los controles son los nativos y el cuerpo de texto es SF. Un cambio de color se hace en los dos sitios.

## Do's and Don'ts

### Do:
- **Do** editar la regla existente en `main.css` cuando cambie un componente.
- **Do** reflejar la acción en pantalla antes de que responda la API, y deshacerla si falla.

### Don't:
- **Don't** escribir colores sueltos en un componente ni reglas por tema: usar un token y remapearlo en `html[data-theme='dark']`.
- **Don't** poner antetítulos en mayúsculas sobre los títulos de modal.
- **Don't** usar diálogos nativos (`confirm`, `alert`, `prompt`).
