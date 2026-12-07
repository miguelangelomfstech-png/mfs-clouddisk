# MFS CloudDisk

Unidade virtual ilimitada no Windows integrada ao Telegram, desenvolvida pela **MFS Tech**.

## Downloads (v1.0.0)
- [Baixar Instalador Windows (MFS-CloudDisk-Instalador-1.0.0.exe)](https://github.com/miguelangelomfstech-png/mfs-clouddisk/releases/latest/download/MFS-CloudDisk-Instalador-1.0.0.exe)
- [Baixar Manual do Usuário em PDF (Manual-MFS-CloudDisk.pdf)](https://github.com/miguelangelomfstech-png/mfs-clouddisk/releases/latest/download/Manual-MFS-CloudDisk.pdf)
- [Baixar Pacote Completo ZIP (MFS-CloudDisk-v1.0.0-Distribuicao.zip)](https://github.com/miguelangelomfstech-png/mfs-clouddisk/releases/latest/download/MFS-CloudDisk-v1.0.0-Distribuicao.zip)

## Recursos
- **Unidade no Explorador de Arquivos (`T:`):** montagem via WebDAV local + `rclone` + **WinFsp**.
- **Chave oficial da API do Telegram:** tela guiada na primeira abertura para informar `api_id` e `api_hash` de `my.telegram.org`, armazenados de forma cifrada com DPAPI do Windows (`safeStorage`).
- **Login por QR Code ou telefone:** suporte completo a verificação em duas etapas (2FA).
- **Arquivos de qualquer tamanho:** divisão transparente em partes menores que 2 GB com leitura em streaming (`Range`).
- **Envio direto sem encher o disco `C:`:** modo padrão sem cache de disco permanente, com opção de ativar cache local configurável em outra pasta ou unidade.
- **Sincronização organizada:** importa mídias e documentos de Mensagens Salvas, grupos e canais em categorias (`Fotos`, `Vídeos`, `Músicas`, `Documentos`, `Programas`, `Compactados`, `Outros`), com agendamento por intervalo ou horário fixo.
- **Pastas como canais privados:** pastas de primeiro nível criadas na unidade espelham canais privados no Telegram nos dois sentidos.
- **Criptografia opcional AES-256-GCM:** cifra os arquivos localmente antes do envio.

## Documentação e distribuição
- Manual do Usuário completo em PDF: [docs/Manual-MFS-CloudDisk.pdf](docs/Manual-MFS-CloudDisk.pdf)
- Gerar novamente o PDF do manual: `npm run manual`

## Desenvolvimento e testes
```powershell
npm install
npm test
npm run manual
npm start
npm run dist
```

Observação: antes de compilar ou rodar em desenvolvimento, coloque os binários oficiais `rclone.exe`, `winfsp.msi` e suas licenças (`LICENSE-rclone.txt`, `LICENSE-winfsp.txt`) na pasta `vendor/`. O instalador NSIS gerado por `npm run dist` instala o WinFsp automaticamente caso ainda não exista no computador de destino.
