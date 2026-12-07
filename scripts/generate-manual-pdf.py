"""Gera o Manual do Usuário em PDF do MFS CloudDisk v1.0.0 com layout Fluent Light."""
import os
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    Image,
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS_DIR = os.path.join(ROOT, "docs")
PDF_PATH = os.path.join(DOCS_DIR, "Manual-MFS-CloudDisk.pdf")
ICON_PATH = os.path.join(ROOT, "assets", "icon.png")

FLUENT_BLUE = colors.HexColor("#0067C0")
FLUENT_DARK = colors.HexColor("#0F548C")
TEXT_PRIMARY = colors.HexColor("#1A1A1A")
TEXT_SECONDARY = colors.HexColor("#5C5C5C")
BG_SUBTLE = colors.HexColor("#F5F7FA")
BG_INFO = colors.HexColor("#EEF5FC")
BORDER_LIGHT = colors.HexColor("#DDE3EA")


def build_styles():
    base = getSampleStyleSheet()
    return {
        "cover_title": ParagraphStyle(
            "CoverTitle",
            parent=base["Title"],
            fontName="Helvetica-Bold",
            fontSize=24,
            leading=30,
            alignment=0,
            textColor=TEXT_PRIMARY,
            spaceAfter=4,
        ),
        "cover_sub": ParagraphStyle(
            "CoverSub",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=12,
            leading=17,
            alignment=0,
            textColor=TEXT_SECONDARY,
            spaceAfter=14,
        ),
        "h1": ParagraphStyle(
            "SectionH1",
            parent=base["Heading1"],
            fontName="Helvetica-Bold",
            fontSize=15,
            leading=20,
            textColor=FLUENT_BLUE,
            spaceBefore=14,
            spaceAfter=6,
            keepWithNext=True,
        ),
        "h2": ParagraphStyle(
            "SectionH2",
            parent=base["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=11.5,
            leading=16,
            textColor=TEXT_PRIMARY,
            spaceBefore=10,
            spaceAfter=4,
            keepWithNext=True,
        ),
        "body": ParagraphStyle(
            "BodyTextPT",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=10,
            leading=15,
            textColor=TEXT_PRIMARY,
            spaceAfter=6,
        ),
        "bullet": ParagraphStyle(
            "BulletPT",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=10,
            leading=14.5,
            textColor=TEXT_PRIMARY,
            leftIndent=14,
            firstLineIndent=-10,
            spaceAfter=4,
        ),
        "callout": ParagraphStyle(
            "CalloutPT",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=9.5,
            leading=14,
            textColor=TEXT_PRIMARY,
        ),
        "code": ParagraphStyle(
            "CodePT",
            parent=base["Code"],
            fontName="Courier",
            fontSize=9,
            leading=13,
            textColor=TEXT_PRIMARY,
        ),
        "tbl_head": ParagraphStyle(
            "TblHead",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=9.5,
            leading=13,
            textColor=colors.white,
        ),
        "tbl_cell": ParagraphStyle(
            "TblCell",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=9.2,
            leading=13,
            textColor=TEXT_PRIMARY,
        ),
    }


def draw_cover_chrome(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setFillColor(FLUENT_BLUE)
    canvas.rect(0, h - 8 * mm, w, 8 * mm, fill=1, stroke=0)
    canvas.setStrokeColor(BORDER_LIGHT)
    canvas.line(54, 38, w - 54, 38)
    canvas.setFont("Helvetica", 8.5)
    canvas.setFillColor(TEXT_SECONDARY)
    canvas.drawString(54, 24, "MFS Tech  |  Manual de Distribuição Oficial")
    canvas.drawRightString(w - 54, 24, "Versão 1.0.0  |  Windows 10 / 11 (64 bits)")
    canvas.restoreState()


def draw_page_chrome(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setStrokeColor(BORDER_LIGHT)
    canvas.line(54, h - 42, w - 54, h - 42)
    canvas.setFont("Helvetica-Bold", 8.5)
    canvas.setFillColor(FLUENT_BLUE)
    canvas.drawString(54, h - 34, "MFS CloudDisk v1.0.0")
    canvas.setFont("Helvetica", 8.5)
    canvas.setFillColor(TEXT_SECONDARY)
    canvas.drawRightString(w - 54, h - 34, "Manual do Usuário")

    canvas.line(54, 38, w - 54, 38)
    canvas.drawString(54, 24, "MFS Tech  |  Software Livre (Licença MIT)")
    canvas.drawRightString(w - 54, 24, f"Página {doc.page}")
    canvas.restoreState()


def callout_box(title, body_text, styles, bg=BG_INFO, accent=FLUENT_BLUE):
    content = Paragraph(f"<b>{title}</b><br/>{body_text}", styles["callout"])
    t = Table([[content]], colWidths=[487])
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), bg),
                ("LINEBEFORE", (0, 0), (0, -1), 3.5, accent),
                ("BOX", (0, 0), (-1, -1), 0.5, BORDER_LIGHT),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
            ]
        )
    )
    return KeepTogether([t, Spacer(1, 8)])


def styled_table(headers, rows, col_widths, styles):
    data = [[Paragraph(h, styles["tbl_head"]) for h in headers]]
    for row in rows:
        data.append([Paragraph(cell, styles["tbl_cell"]) for cell in row])
    t = Table(data, colWidths=col_widths, repeatRows=1)
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), FLUENT_BLUE),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, BG_SUBTLE]),
                ("GRID", (0, 0), (-1, -1), 0.5, BORDER_LIGHT),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    return KeepTogether([t, Spacer(1, 10)])


def bullet(text, styles):
    return Paragraph(f"•  {text}", styles["bullet"])


def build_pdf():
    os.makedirs(DOCS_DIR, exist_ok=True)
    styles = build_styles()

    doc = SimpleDocTemplate(
        PDF_PATH,
        pagesize=A4,
        leftMargin=54,
        rightMargin=54,
        topMargin=58,
        bottomMargin=52,
        title="Manual do Usuário - MFS CloudDisk v1.0.0",
        author="MFS Tech",
    )

    story = []

    # Capa / Folha de Rosto
    story.append(Spacer(1, 18))
    if os.path.exists(ICON_PATH):
        logo = Image(ICON_PATH, width=54, height=54)
        header_tbl = Table(
            [
                [
                    logo,
                    [
                        Paragraph("MFS CloudDisk", styles["cover_title"]),
                        Paragraph(
                            "Manual do Usuário e Guia de Instalação (Versão 1.0.0)",
                            styles["cover_sub"],
                        ),
                    ],
                ]
            ],
            colWidths=[66, 421],
        )
        header_tbl.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ]
            )
        )
        story.append(header_tbl)
    else:
        story.append(Paragraph("MFS CloudDisk", styles["cover_title"]))
        story.append(Paragraph("Manual do Usuário e Guia de Instalação (Versão 1.0.0)", styles["cover_sub"]))

    story.append(Spacer(1, 10))
    story.append(
        Paragraph(
            "O MFS CloudDisk transforma a sua conta do Telegram em uma unidade de disco virtual no Explorador de Arquivos do Windows (por padrão na letra <b>T:</b>), permitindo copiar, abrir, organizar e reproduzir arquivos diretamente pela nuvem privada da sua própria conta.",
            styles["body"],
        )
    )
    story.append(Spacer(1, 6))

    story.append(
        callout_box(
            "Resumo do pacote de distribuição",
            "Este pacote inclui o instalador completo (<b>MFS-CloudDisk-Instalador-1.0.0.exe</b>), com os componentes <b>rclone</b> e <b>WinFsp</b> já integrados, além deste manual em PDF. Nenhuma credencial pessoal acompanha o instalador: cada usuário conecta sua própria chave e conta do Telegram.",
            styles,
        )
    )

    story.append(Paragraph("Sumário do Manual", styles["h2"]))
    toc_rows = [
        ["1. Visão geral e recursos principais", "Página 2"],
        ["2. Requisitos do sistema e instalação passo a passo", "Página 2"],
        ["3. Primeira configuração: chave da API do Telegram (my.telegram.org)", "Página 3"],
        ["4. Login com QR Code, telefone e proteção DPAPI", "Página 3"],
        ["5. Uso diário da unidade virtual T: no Windows Explorer", "Página 4"],
        ["6. Sincronização de Mensagens Salvas, grupos e canais", "Página 4"],
        ["7. Opções avançadas, cache e criptografia AES-256-GCM", "Página 5"],
        ["8. Solução de problemas, logs e desinstalação", "Página 6"],
    ]
    story.append(styled_table(["Seção", "Referência"], toc_rows, [390, 97], styles))

    story.append(
        callout_box(
            "Boas práticas de segurança de dados",
            "Os arquivos enviados ficam salvos em canais privados da sua própria conta do Telegram. Para documentos insubstituíveis, mantenha sempre uma segunda cópia de segurança em outro meio físico ou serviço.",
            styles,
            bg=BG_SUBTLE,
            accent=FLUENT_DARK,
        )
    )

    story.append(PageBreak())

    # Seção 1
    story.append(Paragraph("1. Visão geral e recursos principais", styles["h1"]))
    story.append(
        Paragraph(
            "Desenvolvido pela MFS Tech sob licença MIT, o MFS CloudDisk combina um servidor WebDAV local autenticado por token efêmero, o cliente oficial GramJS (MTProto), o gerenciador de montagem rclone e o driver WinFsp para integrar a nuvem do Telegram ao Windows como uma unidade comum.",
            styles["body"],
        )
    )
    for item in [
        "<b>Unidade integrada no Explorador:</b> aparece em Este Computador (letra T: ou outra livre de sua escolha).",
        "<b>Arquivos de qualquer tamanho:</b> arquivos acima do limite de 2 GB do Telegram são divididos automaticamente em partes sequenciais (~1,9 GB) e reunidos na leitura em streaming.",
        "<b>Envio direto sem encher o disco C:</b> modo padrão que envia direto para o Telegram sem acumular gigabytes em cache local.",
        "<b>Pastas espelhadas em canais privados:</b> cada pasta criada na raiz da unidade vira um canal privado próprio no Telegram, nos dois sentidos.",
        "<b>Sincronização inteligente:</b> importa mídias e documentos de Mensagens Salvas, grupos e canais organizados por categoria (Fotos, Vídeos, Músicas, Documentos, Programas, Compactados e Outros).",
        "<b>Criptografia opcional AES-256-GCM:</b> cifra o conteúdo e embaralha os nomes dos arquivos no seu computador antes do envio.",
        "<b>Vários computadores:</b> o índice é salvo no canal privado principal e mesclado automaticamente quando você entra na mesma conta em outro PC.",
    ]:
        story.append(bullet(item, styles))

    # Seção 2
    story.append(Paragraph("2. Requisitos do sistema e instalação passo a passo", styles["h1"]))
    story.append(Paragraph("<b>Requisitos mínimos:</b>", styles["body"]))
    for req in [
        "Windows 10 ou Windows 11 (64 bits).",
        "Conexão com a internet e uma conta ativa no Telegram.",
        "Aproximadamente 350 MB livres em disco para o aplicativo e componentes.",
    ]:
        story.append(bullet(req, styles))

    story.append(Paragraph("<b>Como instalar:</b>", styles["h2"]))
    for step in [
        "<b>1.</b> Execute o arquivo <b>MFS-CloudDisk-Instalador-1.0.0.exe</b>.",
        "<b>2.</b> Caso o Windows SmartScreen exiba <i>\"O Windows protegeu o computador\"</i> (o aplicativo é independente e não possui certificado pago), clique em <b>Mais informações</b> e depois em <b>Executar assim mesmo</b>.",
        "<b>3.</b> Siga o assistente de instalação escolhendo o diretório desejado e clique em <b>Instalar</b>.",
        "<b>4.</b> Se o driver <b>WinFsp</b> ainda não estiver presente no seu Windows, o instalador iniciará o componente automaticamente e o Windows exibirá a janela de Controle de Conta de Usuário (UAC). Clique em <b>Sim</b> para concluir a instalação do driver.",
        "<b>5.</b> Ao final, os atalhos são criados na Área de Trabalho e no Menu Iniciar.",
    ]:
        story.append(bullet(step, styles))

    # Seção 3
    story.append(PageBreak())
    story.append(Paragraph("3. Primeira configuração: chave da API do Telegram", styles["h1"]))
    story.append(
        Paragraph(
            "Na primeira abertura, o MFS CloudDisk solicita um <b>App api_id</b> e um <b>App api_hash</b> próprios. Isso garante que você use sua própria chave oficial do Telegram, sem depender de chaves compartilhadas de terceiros.",
            styles["body"],
        )
    )
    for step in [
        "<b>Passo 1:</b> Clique no botão <b>Abrir my.telegram.org/apps</b> na tela inicial do MFS CloudDisk.",
        "<b>Passo 2:</b> Informe seu número de telefone com código do país (ex.: +55 ou +351) e insira o código de confirmação enviado pelo próprio Telegram.",
        "<b>Passo 3:</b> Acesse <b>API development tools</b> e preencha o formulário:",
    ]:
        story.append(bullet(step, styles))

    api_rows = [
        ["App title", "Nome de sua preferência (ex.: MFS CloudDisk)"],
        ["Short name", "Identificador curto sem espaços, 5 a 32 letras/números (ex.: mfsclouddisk)"],
        ["URL", "Deixe em branco (apague o prefixo https:// caso apareça preenchido)"],
        ["Platform", "Selecione <b>Desktop</b>"],
        ["Description", "Opcional (pode deixar em branco ou escrever uso pessoal)"],
    ]
    story.append(styled_table(["Campo no portal", "O que preencher"], api_rows, [140, 347], styles))

    story.append(
        bullet(
            "<b>Passo 4:</b> Clique em <b>Create application</b>, copie o número de <b>App api_id</b> e a sequência de 32 caracteres de <b>App api_hash</b>, cole no MFS CloudDisk e clique em <b>Salvar chave e continuar</b>.",
            styles,
        )
    )
    story.append(
        callout_box(
            "Proteção local das credenciais",
            "Tanto o api_hash quanto a sessão do Telegram e a chave de criptografia são armazenados em <b>%APPDATA%\\mfs-clouddisk\\dados\\config.json</b> protegidos pela API DPAPI do Windows (safeStorage), vinculada exclusivamente ao seu usuário neste computador.",
            styles,
        )
    )

    # Seção 4
    story.append(Paragraph("4. Login com QR Code, telefone e 2FA", styles["h1"]))
    story.append(
        Paragraph(
            "Após salvar a chave da API, o aplicativo exibe a tela de conexão com o Telegram. Você pode escolher entre dois métodos:",
            styles["body"],
        )
    )
    for m in [
        "<b>QR Code (recomendado):</b> no celular, abra o Telegram, acesse <b>Configurações</b>, depois <b>Dispositivos</b> e toque em <b>Conectar dispositivo</b>. Aponte a câmera para o QR Code na janela do MFS CloudDisk.",
        "<b>Número de telefone:</b> alterne para a aba <b>Telefone</b>, digite seu número com DDI e DDD (ex.: +55 11 99999-9999) e informe o código recebido no Telegram.",
        "<b>Verificação em duas etapas (2FA):</b> se sua conta tiver senha adicional, o aplicativo solicitará a senha logo após o QR Code ou código SMS.",
    ]:
        story.append(bullet(m, styles))
    story.append(
        Paragraph(
            "Assim que o login for concluído, o MFS CloudDisk cria (ou localiza) o canal privado <b>MFS CloudDisk</b> na sua conta, restaura o índice remoto caso exista e monta automaticamente a unidade virtual.",
            styles["body"],
        )
    )

    # Seção 5
    story.append(PageBreak())
    story.append(Paragraph("5. Uso diário da unidade virtual T: no Windows Explorer", styles["h1"]))
    story.append(
        Paragraph(
            "Com a unidade montada, clique em <b>Abrir no Explorador</b> ou acesse <b>Este Computador</b> e abra <b>MFS CloudDisk (T:)</b>.",
            styles["body"],
        )
    )
    for item in [
        "<b>Copiar e colar arquivos:</b> arraste arquivos ou pastas para dentro de T: normalmente. Arquivos maiores que 2 GB são fatiados de forma automática durante o envio e reproduzidos inteiros na abertura.",
        "<b>Mover, copiar e renomear dentro da unidade:</b> essas operações atualizam apenas o índice virtual, sem reenviar os arquivos pela internet.",
        "<b>Pastas como canais privados:</b> toda pasta criada na raiz de T: gera automaticamente um canal privado chamado <i>MFS CloudDisk - NomeDaPasta</i> no seu Telegram. Renomear a pasta renomeia o canal correspondente.",
        "<b>Execução em segundo plano:</b> ao fechar a janela principal no botão X, o aplicativo minimiza para a bandeja do sistema (ao lado do relógio) mantendo a unidade T: montada. Para encerrar por completo, clique com o botão direito no ícone da bandeja e escolha <b>Sair</b>.",
    ]:
        story.append(bullet(item, styles))

    # Seção 6
    story.append(Paragraph("6. Sincronização de Mensagens Salvas, grupos e canais", styles["h1"]))
    story.append(
        Paragraph(
            "Na aba <b>Sincronização</b>, você pode espelhar arquivos que já recebeu ou guardou no Telegram diretamente para a pasta <b>T:\\Telegram\\...</b> sem duplicar arquivos na nuvem.",
            styles["body"],
        )
    )
    for item in [
        "Clique em <b>Carregar conversas</b> para listar Mensagens Salvas, grupos e canais da sua conta.",
        "Use a barra de busca para filtrar conversas pelo nome e marque as caixas das conversas desejadas.",
        "Configure a <b>Sincronização automática</b> em dois modos: por intervalo (de 5 a 1440 minutos; padrão 15 minutos) ou em horário fixo diário.",
        "Clique em <b>Salvar preferências de sincronização</b> e depois em <b>Sincronizar agora</b>.",
        "Os itens importados aparecem organizados automaticamente em subpastas: <b>Fotos</b>, <b>Vídeos</b>, <b>Músicas</b>, <b>Documentos</b>, <b>Programas</b>, <b>Compactados</b> e <b>Outros</b>.",
    ]:
        story.append(bullet(item, styles))

    # Seção 7
    story.append(PageBreak())
    story.append(Paragraph("7. Opções avançadas, cache e criptografia AES-256-GCM", styles["h1"]))
    story.append(
        Paragraph(
            "Na aba <b>Opções</b>, você ajusta o comportamento de inicialização, disco, miniaturas e privacidade:",
            styles["body"],
        )
    )

    mode_rows = [
        [
            "Envio direto sem encher o disco C: (padrão)",
            "Envia os dados diretamente para o Telegram com cache VFS mínimo, evitando ocupar o SSD/HD principal.",
            "Cópia no Explorer acompanha a velocidade real de upload da internet.",
        ],
        [
            "Com cache em disco",
            "Gravação rápida no Explorador com fila de envio em segundo plano; permite escolher o limite (GB) e mover a pasta de cache para outro disco.",
            "Consome espaço temporário em disco até o limite configurado.",
        ],
    ]
    story.append(styled_table(["Modo de envio", "Como funciona", "Impacto"], mode_rows, [130, 195, 162], styles))

    for opt in [
        "<b>Iniciar com o Windows:</b> inicia o MFS CloudDisk oculto na bandeja ao ligar o computador e remonta a unidade automaticamente.",
        "<b>Pré-carregamento de miniaturas e cache de prévias:</b> controla o limite em MB para carregar ícones, fotos e início de vídeos com mais agilidade; pastas abandonadas de cache são limpas automaticamente.",
        "<b>Criptografia opcional (AES-256-GCM):</b> ao ativar com uma senha (mínimo 4 caracteres), cada arquivo enviado passa a ser cifrado localmente antes do upload e gravado com nome aleatório no Telegram. Sem a sua conta e a sua senha, ninguém consegue abrir o conteúdo.",
    ]:
        story.append(bullet(opt, styles))

    story.append(
        callout_box(
            "Atenção com a senha de criptografia",
            "Se você ativar a criptografia opcional, guarde sua senha em local seguro. Ela não é enviada para nenhum servidor e não pode ser recuperada caso seja perdida.",
            styles,
            bg=BG_SUBTLE,
            accent=FLUENT_DARK,
        )
    )

    # Seção 8
    story.append(PageBreak())
    story.append(Paragraph("8. Solução de problemas, logs e desinstalação", styles["h1"]))
    trouble_rows = [
        [
            "A unidade T: não monta ou aparece aviso de WinFsp",
            "Verifique se o WinFsp está instalado (C:\\Program Files (x86)\\WinFsp). Se você recusou o aviso UAC durante a instalação, reinstale o aplicativo e clique em Sim quando o Windows pedir permissão.",
        ],
        [
            "Letra T: já está ocupada no PC",
            "Na aba Unidade, selecione outra letra livre na lista suspensa e clique em Montar unidade.",
        ],
        [
            "Erro ao salvar api_id ou api_hash",
            "Confira se api_id contém apenas dígitos e api_hash tem exatamente 32 caracteres hexadecimais copiados de my.telegram.org/apps.",
        ],
        [
            "Cópia grande demora para finalizar no modo direto",
            "No envio direto, a barra de cópia do Windows acompanha o envio real pela internet. Para cópias rápidas em fila, mude para Com cache em disco em Opções.",
        ],
        [
            "Diagnóstico técnico e suporte",
            "Abra a aba Registro no aplicativo ou clique em Abrir pasta de dados para acessar o arquivo registro.log em %APPDATA%\\mfs-clouddisk\\dados.",
        ],
    ]
    story.append(styled_table(["Situação", "O que fazer"], trouble_rows, [175, 312], styles))

    story.append(Paragraph("<b>Como desinstalar:</b>", styles["h2"]))
    story.append(
        Paragraph(
            "Antes de desinstalar, clique com o botão direito no ícone do MFS CloudDisk na bandeja do sistema e selecione <b>Sair</b>. Em seguida, abra <b>Configurações do Windows → Aplicativos → Aplicativos instalados</b>, localize <b>MFS CloudDisk</b> e clique em <b>Desinstalar</b>. Os arquivos que já foram enviados ao Telegram permanecem preservados na sua conta.",
            styles["body"],
        )
    )
    story.append(Spacer(1, 8))
    story.append(
        callout_box(
            "Licença e componentes de terceiros",
            "O MFS CloudDisk é distribuído sob licença MIT (MFS Tech). Utiliza Electron (MIT), GramJS (MIT), qrcode (MIT), rclone (MIT) e WinFsp (GPLv3 com exceção FLOSS). Este programa é independente e não possui afiliação oficial com o Telegram.",
            styles,
            bg=BG_SUBTLE,
            accent=FLUENT_DARK,
        )
    )

    doc.build(story, onFirstPage=draw_cover_chrome, onLaterPages=draw_page_chrome)
    print(f"PDF gerado com sucesso: {PDF_PATH} ({os.path.getsize(PDF_PATH)} bytes)")


if __name__ == "__main__":
    build_pdf()
