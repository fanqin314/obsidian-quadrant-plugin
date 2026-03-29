const { Plugin, ItemView } = require('obsidian');

const VIEW_TYPE = 'quadrant-view';

class QuadrantView extends ItemView {
    constructor(leaf, plugin) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType() { return VIEW_TYPE; }
    getDisplayText() { return '四象限任务板'; }

    async onOpen() {
        const container = this.contentEl;
        container.empty();

        const adapter = this.plugin.app.vault.adapter;
        const htmlPath = '.obsidian/plugins/my-quadrant/quadrant.html';
        let htmlContent = '';

        try {
            htmlContent = await adapter.read(htmlPath);
        } catch (err) {
            console.error('读取 quadrant.html 失败', err);
            container.createEl('div', {
                text: '无法加载任务板，请检查 quadrant.html 是否存在',
                cls: 'error-message'
            });
            return;
        }

        container.innerHTML = htmlContent;

        const scripts = container.querySelectorAll('script');
        for (let script of scripts) {
            const newScript = document.createElement('script');
            if (script.src) {
                newScript.src = script.src;
            } else {
                newScript.textContent = script.textContent;
            }
            container.appendChild(newScript);
            script.remove();
        }

        container.style.height = '100%';
        container.style.padding = '0';
        container.style.margin = '0';

        window.addEventListener('message', async (event) => {
            if (event.data.type === 'getCurrentNoteTasks') {
                try {
                    const activeFile = this.plugin.app.workspace.getActiveFile();
                    if (!activeFile) {
                        event.source.postMessage({ type: 'noteTasksResult', tasks: [], error: '没有打开笔记' }, event.origin);
                        return;
                    }
                    const content = await this.plugin.app.vault.read(activeFile);
                    const lines = content.split('\n');
                    const tasks = [];
                    for (let i = 0; i < lines.length; i++) {
                        const line = lines[i];
                        const match = line.match(/^-\s*\[\s*\]\s+(.*)$/);
                        if (match) {
                            let titlePart = match[1];
                            // 解析标记：!重要性X;紧急性Y!
                            let importance = 3, urgency = 3;
                            let date = '';
                            let markersMatch = titlePart.match(/!([^!]+)!/);
                            if (markersMatch) {
                                const markers = markersMatch[1];
                                const impMatch = markers.match(/重要性(\d+)/i);
                                const urgMatch = markers.match(/紧急性(\d+)/i);
                                if (impMatch) importance = parseInt(impMatch[1]);
                                if (urgMatch) urgency = parseInt(urgMatch[1]);
                                // 从 titlePart 中移除标记部分
                                titlePart = titlePart.replace(/!.*!/, '').trim();
                            }
                            // 解析日期 @YYYY-MM-DD
                            const dateMatch = titlePart.match(/@(\d{4}-\d{2}-\d{2})/);
                            if (dateMatch) {
                                date = dateMatch[1];
                                titlePart = titlePart.replace(/@\d{4}-\d{2}-\d{2}/, '').trim();
                            }
                            const title = titlePart.trim();
                            if (title) {
                                tasks.push({
                                    title,
                                    importance,
                                    urgency,
                                    date,
                                    sourcePath: activeFile.path,
                                    rawLine: line
                                });
                            }
                        }
                    }
                    event.source.postMessage({ type: 'noteTasksResult', tasks: tasks, error: null }, event.origin);
                } catch (err) {
                    event.source.postMessage({ type: 'noteTasksResult', tasks: [], error: '读取文件失败' }, event.origin);
                }
            } else if (event.data.type === 'updateNoteTask') {
                const { sourcePath, rawLine, newTitle, importance, urgency, date } = event.data;
                const file = this.plugin.app.vault.getAbstractFileByPath(sourcePath);
                if (file && file.extension === 'md') {
                    try {
                        let content = await this.plugin.app.vault.read(file);
                        const lines = content.split('\n');
                        const lineIndex = lines.findIndex(l => l === rawLine);
                        if (lineIndex === -1) {
                            event.source.postMessage({ type: 'updateNoteTaskResult', success: false, error: '未找到原始行' }, event.origin);
                            return;
                        }
                        // 构建新的任务行
                        let newLine = `- [ ] ${newTitle}`;
                        // 添加标记（如果重要性或紧急性不是默认3，或者有日期，才加）
                        if (importance !== 3 || urgency !== 3 || date) {
                            let markers = '';
                            if (importance !== 3 || urgency !== 3) {
                                markers = `!重要性${importance};紧急性${urgency}!`;
                            }
                            if (date) markers += ` @${date}`;
                            newLine += ` ${markers.trim()}`;
                        }
                        lines[lineIndex] = newLine;
                        await this.plugin.app.vault.modify(file, lines.join('\n'));
                        event.source.postMessage({ type: 'updateNoteTaskResult', success: true }, event.origin);
                    } catch (err) {
                        console.error('更新笔记失败', err);
                        event.source.postMessage({ type: 'updateNoteTaskResult', success: false, error: err.message }, event.origin);
                    }
                } else {
                    event.source.postMessage({ type: 'updateNoteTaskResult', success: false, error: '文件不存在或不是 markdown' }, event.origin);
                }
            } else if (event.data.type === 'completeNoteTask') {
                const { sourcePath, rawLine } = event.data;
                const file = this.plugin.app.vault.getAbstractFileByPath(sourcePath);
                if (file && file.extension === 'md') {
                    try {
                        let content = await this.plugin.app.vault.read(file);
                        const newContent = content.replace(rawLine, rawLine.replace(/^(-\s*)\[\s*\]/, '$1[x]'));
                        await this.plugin.app.vault.modify(file, newContent);
                        event.source.postMessage({ type: 'completeNoteTaskResult', success: true }, event.origin);
                    } catch (err) {
                        console.error('完成笔记任务失败', err);
                        event.source.postMessage({ type: 'completeNoteTaskResult', success: false, error: err.message }, event.origin);
                    }
                } else {
                    event.source.postMessage({ type: 'completeNoteTaskResult', success: false, error: '文件不存在或不是 markdown' }, event.origin);
                }
            }
        });
    }

    async onClose() {}
}

module.exports = class MyQuadrantPlugin extends Plugin {
    async onload() {
        this.registerView(VIEW_TYPE, (leaf) => new QuadrantView(leaf, this));

        this.addRibbonIcon('clipboard-list', '四象限任务板', () => {
            this.activateView();
        });

        this.addCommand({
            id: 'open-quadrant-view',
            name: '打开四象限任务板',
            callback: () => this.activateView()
        });
    }

    async activateView() {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
        if (!leaf) {
            leaf = workspace.getLeaf(true);
            await leaf.setViewState({ type: VIEW_TYPE, active: true });
        }
        workspace.revealLeaf(leaf);
    }
};