# Feature: cuartos-siembra-merito — sembrar los 8 clasificados por mérito

## Objective
Que en el formato CUARTOS (3 zonas, 9–15 equipos) los 8 clasificados se siembren
1..8 por mérito real y no por la letra de la zona, de modo que el 1° y el 2° solo
puedan cruzarse en la final. Reemplaza la siembra por orden de zona
`[A1, B1, C1, A2, B2, C2, mejor tercero, ganador repechaje]`.

## Specs

- **S1 — Orden de siembra por mérito.** Los 7 clasificados conocidos al cerrar los
  grupos (3 primeros, 3 segundos y el mejor tercero) se ordenan con la misma cadena
  de mérito de las zonas (`won` → `setDiff` → `pointDiff` → `pointsFor`,
  `compareStandingMerit`). El ganador del repechaje es el seed 8. Si dos equipos
  empatan en toda la cadena, se conserva el orden de clasificación
  (`A1, B1, C1, A2, B2, C2, mejor tercero`) como criterio estable de colocación,
  no como desempate deportivo.
  (Nota: con zonas desiguales —4/5/5— `won` compara cantidades de partidos
  distintas; se reutiliza la misma cadena cross-zone que ya usa `selectBestSecond`.
  Normalizar por partido es una decisión de producto aparte, fuera de alcance.)
- **S2 — Cruces de cuartos.** `CUARTOS_1` = seed 1 vs seed 8 (el seed 8 es el
  ganador del repechaje; el lado queda abierto hasta que se juegue `REPECHAJE_1`).
  `CUARTOS_2` = seed 2 vs seed 7. `CUARTOS_3` = seed 3 vs seed 6.
  `CUARTOS_4` = seed 4 vs seed 5.
- **S3 — Semis.** Se mantienen `SEMIFINAL_1` = ganador(Q1) vs ganador(Q4) y
  `SEMIFINAL_2` = ganador(Q2) vs ganador(Q3). Con S2, esto es
  `(1/8 vs 4/5)` y `(2/7 vs 3/6)`: los seeds 1 y 2 quedan en mitades opuestas y no
  pueden cruzarse antes de la final.
- **S4 — Mejor tercero.** La elección del mejor tercero sigue igual (regla de Andi
  restringida a los 2 primeros de cada zona). Una vez elegido, se siembra por su
  mérito completo, no queda fijo en el seed 7.
- **S5 — Repechaje.** `REPECHAJE_1` sigue enfrentando a los dos terceros que no
  clasificaron directo. Su ganador llena el lado abierto de `CUARTOS_1`
  (seed 8 vs seed 1).
- **S6 — Sin cambios de formato/UI.** La columna izquierda de la vista de llaves
  sigue siendo `[REPECHAJE_1, CUARTOS_1, CUARTOS_4, CUARTOS_2, CUARTOS_3]`:
  agrupa Q1+Q4 (SF1) y Q2+Q3 (SF2), que es exactamente la estructura de S3. Solo
  se actualizan comentarios.
- **S7 — Tests.** Actualizar las expectativas de `brackets.test.ts` y
  `back.integration.test.ts` al nuevo orden. Agregar un test de regresión con dos
  campeones invictos que verifique que caen en mitades opuestas.

## Tasks

- [x] T1 — `standings.ts`: exportar `compareStandingMerit`.
- [x] T2 — `brackets.ts`: rankear los 7 clasificados y armar QF1..QF4 1v8/2v7/3v6/4v5.
- [x] T3 — `back.ts` y `front/bracket.ts`: actualizar comentarios (sin cambio de lógica).
- [x] T4 — Tests unitarios: expectativas nuevas + regresión de mitades opuestas.
- [x] T5 — Tests de integración CUARTOS: expectativas nuevas.
- [x] T6 — `npx tsc --noEmit` + `npm test` (dos corridas).
- [x] T7 — Reparar en producción Principiantes Etapa 8 (cuadro real jugado).
- [x] T8 — Documentar y commitear en la rama.

## Log

### L1 — Pedido del usuario (2026-12-03, textual)
"Quiero que lo arregles vos en produccion. Y que despues quede arreglado este tema
para futuros torneos. Porque paso lo mismo en la etapa 8 de intermedios/avanzados
y ahi no se corrigio. Se jugó nomas."

### L2 — Cuadro real de Principiantes Etapa 8 (textual)
"En vez de cruzarse Santi y Vivi contra Mateo y Lu en semis. Andi cambio y se jugó
Seba y Liz contra Vivi y Santi. Luego en la otra semi jugaron Yuliano y Ruth contra
Mateo y Lu. Y la final se jugó Santi y Vivi contra Mateo y Lu. Y ganaron la fecha
nuevamente Mateo y Lu. Tercer puesto gano Yuliano y Ruth."

### L3 — Diagnóstico
La siembra actual (`brackets.ts`, `buildCuartosBrackets`) usa el orden de zona
`[A1, B1, C1, A2, B2, C2, mejor3, RE]`, no un ranking por mérito. Con 1v8/2v7/3v6/4v5
sobre ese orden, dos campeones fuertes pueden caer en la misma mitad (A1 y C1 en
Q1 y Q4). Caso real: Principiantes E8, Mateo/Lu (A1) y Santi/Vivi (C1), ambos 4-0,
en la misma `SEMIFINAL_1`. La spec vieja (`cuartos-siembra-mejor-vs-peor.md`)
copiaba la planilla de Andi, que tenía ese mismo cruce; esta feature cambia la regla.

### L4 — Reparación de producción (2026-12-03)
Se actualizaron las 5 filas de llave de Principiantes E8 en Turso:
QF1 gana Mateo/Lu; SF1 Seba/Liz vs Santi/Vivi (gana Santi/Vivi);
SF2 Yuliano/Ruth vs Mateo/Lu (gana Mateo/Lu); FINAL Santi/Vivi vs Mateo/Lu
(gana Mateo/Lu); BRONZE Seba/Liz vs Yuliano/Ruth (gana Yuliano/Ruth).
Backup: `%TEMP%\opencode\eclipse-etapa8-principiantes-2026-12-03T15-16-20-412Z.json`.
La etapa quedó abierta para cerrarla desde el panel.

### L5 — Verificación (2026-12-03)
- `npx tsc --noEmit` → 0.
- `npm test` x2 → 458/458, 0 fail (ambas corridas).
- Test nuevo: `brackets.test.ts` → "two undefeated zone champions land on opposite
  halves (regression)".
- Integración: 9-team y 14-team actualizados. El 14-team ahora fija `rng: () => 0`
  (4/5/5) para que las aserciones de seeds sean deterministas.
- Producción: reparación aplicada y verificada en Turso; la etapa sigue abierta.
