export const templates = {
  article: String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{amsmath}

\title{Dizgi ile ilk belge}
\author{Yazar adı}
\date{}

\begin{document}
\maketitle

\section{Giriş}
Merhaba! Burası LaTeX çalışma alanınız.
Metni değiştirip yeni PDF almak için derleyin.

\section{Bir denklem}
\[
  \int_0^1 x^2 \, \mathrm{d}x = \frac{1}{3}.
\]

\section{Bir liste}
\begin{itemize}
  \item Sol tarafta belge kaynağı
  \item Sağ tarafta PDF önizlemesi
\end{itemize}
\end{document}
`,
  report: String.raw`\documentclass[11pt,a4paper]{report}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\renewcommand{\contentsname}{İçindekiler}
\renewcommand{\chaptername}{Bölüm}

\title{Proje raporu}
\author{Yazar adı}
\date{\today}

\begin{document}
\maketitle
\tableofcontents

\chapter{Giriş}
Çalışmanın amacını açıklayın.

\chapter{Sonuç}
Bulgularınızı özetleyin.
\end{document}
`,
  blank: String.raw`\documentclass{article}
\usepackage[T1]{fontenc}
\usepackage{lmodern}

\begin{document}

\end{document}
`,
};

export const englishTemplates = {
  article: String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{amsmath}

\title{Your first document with Dizgi}
\author{Author name}
\date{}

\begin{document}
\maketitle

\section{Introduction}
Welcome to your LaTeX workspace. Edit the source and compile it for a new PDF.

\section{An equation}
\[
  \int_0^1 x^2 \, \mathrm{d}x = \frac{1}{3}.
\]

\section{A list}
\begin{itemize}
  \item Document source on the left
  \item PDF preview on the right
\end{itemize}
\end{document}
`,
  report: String.raw`\documentclass[11pt,a4paper]{report}
\usepackage[T1]{fontenc}
\usepackage{lmodern}

\title{Project report}
\author{Author name}
\date{\today}

\begin{document}
\maketitle
\tableofcontents

\chapter{Introduction}
Explain the purpose of the project.

\chapter{Conclusion}
Summarize your findings.
\end{document}
`,
  blank: templates.blank,
};
