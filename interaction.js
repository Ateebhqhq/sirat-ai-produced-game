export const gameState = {
    taqwa: 0,
    dunya: 0,
    knowledge: [],
    inventory: {
        'desert_herb': 0,
        'smoke_bomb': 0
    },
    isInDialogue: false,
    currentSpeaker: null,
    questStage: 0,
    beggarStatus: 'unknown'
};

const dialogueTree = {
    'start': {
        speaker: 'Al-Kindi (The Scholar)',
        text: '"Tariq. The Vizier\'s men are hunting us. They say we harbor extremists. But I must protect the ancient texts. Will you help me hide them, or hand them over to the Vizier to ensure the House of Wisdom survives?"',
        choices: [
            {
                text: "Hide the texts. Knowledge is sacred, no matter the cost.",
                action: () => {
                    updateScores(10, 0); // Taqwa
                    showToast("The Vizier's guards are now hostile.");
                    document.getElementById('quest-text').innerText = "Find the Beggar in the alley. He knows a smuggler's route.";
                    gameState.questStage = 1;
                    return 'end';
                }
            },
            {
                text: "Hand them over. We cannot risk the lives of the scholars.",
                action: () => {
                    updateScores(-5, 15); // Dunya (Pragmatism)
                    showToast("You compromised the knowledge, but bought time.");
                    document.getElementById('quest-text').innerText = "Report to the Vizier's Captain near the Oasis.";
                    gameState.questStage = 2;
                    return 'end';
                }
            }
        ]
    },
    'beggar': {
        speaker: 'The Beggar',
        text: '"Please, Sayyidi... my family starves. Just a few coins. But I must warn you, the shadows in the alleys... they whisper of violence. They pay well for secrets."',
        choices: [
            {
                text: "Give him money (Charity).",
                action: () => {
                    if(gameState.beggarStatus === 'unknown') {
                        updateScores(15, 0);
                        gameState.beggarStatus = 'funded';
                        showToast("You showed mercy. But you funded an extremist informant.");
                        document.getElementById('quest-text').innerText = "The Shadows are multiplying. Survive.";
                    }
                    return 'end';
                }
            },
            {
                text: "Interrogate him (Intimidation).",
                action: () => {
                    if(gameState.beggarStatus === 'unknown') {
                        updateScores(-10, 10);
                        gameState.beggarStatus = 'intimidated';
                        showToast("He flees in terror. The city is safer, but your heart hardens.");
                        document.getElementById('quest-text').innerText = "The beggar dropped a map. Investigate the river.";
                    }
                    return 'end';
                }
            }
        ]
    }
};

export function startDialogue(nodeId, callback) {
    gameState.isInDialogue = true;
    document.getElementById('ui-layer').classList.remove('hidden');
    renderNode(nodeId, callback);
}

function renderNode(nodeId, callback) {
    if (nodeId === 'end') {
        gameState.isInDialogue = false;
        document.getElementById('ui-layer').classList.add('hidden');
        if(callback) callback();
        return;
    }

    const node = dialogueTree[nodeId];
    if (!node) return;

    document.getElementById('speaker-name').innerText = node.speaker;
    
    // Typewriter effect
    const textEl = document.getElementById('dialogue-text');
    textEl.innerText = "";
    let i = 0;
    const typeWriter = setInterval(() => {
        textEl.innerText += node.text.charAt(i);
        i++;
        if(i >= node.text.length) clearInterval(typeWriter);
    }, 20);

    const container = document.getElementById('choices-container');
    container.innerHTML = '';

    node.choices.forEach(choice => {
        const btn = document.createElement('button');
        btn.className = 'choice-btn';
        btn.innerText = choice.text;
        btn.onclick = () => {
            clearInterval(typeWriter);
            const nextNode = choice.action();
            renderNode(nextNode, callback);
        };
        container.appendChild(btn);
    });
}

function updateScores(taqwaChange, dunyaChange) {
    gameState.taqwa += taqwaChange;
    gameState.dunya += dunyaChange;
    
    // Detroit style dynamic world consequences
    if(gameState.dunya > 20) {
        showToast("CRITICAL: Your ruthlessness darkens the sky.");
        document.dispatchEvent(new CustomEvent('environmentChange', { detail: 'dark' }));
    } else if (gameState.taqwa > 20) {
        showToast("CRITICAL: Your mercy brings light, but spawns more enemies.");
        document.dispatchEvent(new CustomEvent('environmentChange', { detail: 'light' }));
    }

    document.getElementById('taqwa-score').innerText = gameState.taqwa;
    document.getElementById('dunya-score').innerText = gameState.dunya;
}

export function showToast(message) {
    const toast = document.getElementById('toast-notification');
    document.getElementById('toast-text').innerText = message;
    toast.classList.remove('hidden');
    
    setTimeout(() => {
        toast.classList.add('hidden');
    }, 4000);
}

export function hideInstructions() {
    document.getElementById('instructions').classList.add('hidden');
}

export function showInstructions() {
    document.getElementById('instructions').classList.remove('hidden');
}

export function initAudio() {
    const wind = document.getElementById('audio-wind');
    const vocals = document.getElementById('audio-vocals');
    wind.play().catch(e => console.log(e));
    vocals.play().catch(e => console.log(e));
}

export function addKnowledge(id, title, desc) {
    if (!gameState.knowledge.find(k => k.id === id)) {
        gameState.knowledge.push({ id, title, desc });
        showToast("Knowledge Acquired: " + title);
        updateJournalUI();
    }
}

function updateJournalUI() {
    const entries = document.getElementById('journal-entries');
    entries.innerHTML = `
        <div style="margin-bottom: 20px; padding: 10px; background: rgba(212,175,55,0.1); border-radius: 5px;">
            <h3 style="color:#d4af37; margin-top:0;">Inventory & Crafting</h3>
            <p>Desert Herbs: <b>${gameState.inventory['desert_herb']}</b></p>
            <p>Smoke Bombs: <b>${gameState.inventory['smoke_bomb']}</b></p>
            <button id="craft-smoke-btn" class="choice-btn" style="padding: 5px 10px; font-size: 12px; margin-top: 10px;">
                Craft Smoke Bomb (Requires 2 Herbs)
            </button>
        </div>
        <hr style="border-color: #333; margin: 15px 0;">
    `;

    document.getElementById('craft-smoke-btn').onclick = () => {
        if(gameState.inventory['desert_herb'] >= 2) {
            gameState.inventory['desert_herb'] -= 2;
            gameState.inventory['smoke_bomb'] += 1;
            showToast("Crafted 1 Smoke Bomb!");
            updateJournalUI();
        } else {
            showToast("Not enough Desert Herbs!");
        }
    };

    gameState.knowledge.forEach(k => {
        entries.innerHTML += `<div class="journal-entry"><h3>${k.title}</h3><p>${k.desc}</p></div>`;
    });
}

export function collectResource(type) {
    if(gameState.inventory[type] !== undefined) {
        gameState.inventory[type]++;
        let name = type.replace('_', ' ').toUpperCase();
        showToast("Collected: " + name);
        updateJournalUI();
    }
}

export function toggleJournal() {
    const journal = document.getElementById('journal-layer');
    if(journal.classList.contains('hidden')) {
        journal.classList.remove('hidden');
        return true; // Is open
    } else {
        journal.classList.add('hidden');
        return false; // Is closed
    }
}
