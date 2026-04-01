# Cloudinary proxy (Firebase Functions)

Este projeto agora inclui uma função HTTP que:
1. recebe uma URL de imagem
2. valida se é uma imagem real
3. baixa a imagem no backend
4. envia para o Cloudinary
5. devolve a `secure_url`

## Antes de publicar

Instale dependências:

```bash
cd functions
npm install
```

Defina os segredos no Firebase:

```bash
firebase functions:secrets:set CLOUDINARY_CLOUD_NAME
firebase functions:secrets:set CLOUDINARY_API_KEY
firebase functions:secrets:set CLOUDINARY_API_SECRET
```

Depois publique:

```bash
firebase deploy --only functions,hosting
```

## Endpoint

A função fica disponível por rewrite em:

`/api/permanent-image`

## Onde o app já usa essa função

- foto do perfil
- logo/URL de organização
- foto de base na investigação
- foto de pessoa no dossiê
- foto de veículo no dossiê

Se a URL já for do Cloudinary, o sistema reutiliza sem reenviar.
