# Aplicativo das lojas (Capacitor)

Casco nativo por escola. Passo a passo completo em [`docs/APP-LOJAS.md`](../docs/APP-LOJAS.md).

```bash
cd mobile
npm ci
cp -r schools/exemplo schools/minha-escola   # edite school.config.json, icon.png e google-services.json
npm run school -- minha-escola               # gera android/ e ios/ (use --android ou --ios para um só)
npm test                                     # testes das regras de configuração e dos ajustes nativos
```

- Node 22 ou superior. O iPhone só compila em Mac (Xcode).
- `android/`, `ios/`, `www/` e `capacitor.config.json` são **gerados**; não edite à mão.
- Cada escola tem a própria pasta em `schools/` (chaves e ícone ficam fora do Git).
- Licenças: tudo MIT; `@capacitor/assets` (apenas ferramenta de build, não entra no aplicativo) usa o `sharp`.
