# STARSHIP: REENTRADA

Simulador 2D (desktop e mobile) da reentrada atmosférica, *belly flop*, manobra de *flip* e captura aérea do **SpaceX Starship** pelos braços da **Mechazilla**.

## Recursos
- **Física e aerodinâmica**: pressão dinâmica `q`, degradação térmica por zonas (nariz, barriga, flaps e dorsal), vento turbulento, atraso hidráulico de flaps/gimbal e propulsão Raptor 3 (`25%–100%`, permitindo *hover* com 1 motor central e `SECO`).
- **Captura aérea na Mechazilla**: torre treliçada à esquerda (`142 m`), mesa OLM, braços *chopsticks* em 2.5D com rastreamento/fechamento automático, colisão física (SAT OBB × AABB) e pinos de captura reforçados.
- **Piloto Automático GNC (FSM de 7 estados)**: `1_REENTRY_INTERFACE` → `7_HOVER_AND_CATCH`, com *blending* RCS→Flaps, *gain scheduling* por `q`, mixagem diferencial dos 4 flaps, overshoot controlado no *flip*, controlador em cascata e captura suave (`< 1 m/s`).
- **Modo Demonstração determinístico**: semente canônica (`DEMO_SEED = 207`) com botões de salto de etapa (`Reentrada`, `Belly Flop`, `Flip`, `Captura`), câmera contínua `C1` e vetores de força.
- **Build 100% offline**: gera um único arquivo HTML autocontido sem dependências externas.

## Como rodar localmente

### Versão pronta (sem servidor)
Abra `dist/starship-reentrada.html` diretamente no navegador.

### Desenvolvimento
Como o projeto usa módulos ES (`type="module"`), sirva a raiz com um servidor HTTP local:

```bash
python3 -m http.server 8080
```

E acesse `http://localhost:8080`.

### Testes automatizados
```bash
node --test tests/physics.test.mjs
```

### Gerar o bundle standalone
```bash
node scripts/build-standalone.mjs
```
O arquivo final será salvo em `dist/starship-reentrada.html`.
