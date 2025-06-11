import { useState, useRef, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css' // Import KaTeX CSS
import { fetchHistoryById, fetchHistoryNamesByPage, saveChatHistory, getHistoryName, saveFile } from '../utils/DataStorage'

const BEGINING = "Begining"
const LOADING = "Loading"
const COMPLETED = "Completed"
const ABORTED = "Aborted"

function ChatBubbles({
    message,
    index,
    chatMessages,
    setChatMessages,
    isLoadingReply,
    setIsLoadingReply,
    selectedChatId,
    fetchHistoryList,
    abortControllerRef
}) {

    const [editContent, setEditContent] = useState(message.content);
    const [isEditing, setIsEditing] = useState(false);


    const handleEditClick = () => {
        setEditContent(message.content);
        setIsEditing(true);
    };

    const handleCancelEdit = () => {
        setIsEditing(false);
    };

    const handleSaveEdit = async () => {

        if (!editContent.trim()) return

        const updatedMessages = [...chatMessages];
        console.log("handleSaveEdit", updatedMessages)
        updatedMessages[index] = {
            ...updatedMessages[index],
            content: editContent,
            created_time: Date.now(),
            edited: true
        };
        console.log("updatedMessages", updatedMessages[index])
        //drop chats behind
        console.log("index", index)
        const newChatMessages = updatedMessages.slice(0, index + 1)

        console.log("newChatMessages", newChatMessages)

        if (isLoadingReply === BEGINING) {
            saveChatHistory(newChatMessages, selectedChatId, getHistoryName(newChatMessages)).then(result => {
                console.log("saveChatHistory result", result)
                //update history list
                fetchHistoryList();
                setIsEditing(false);
            });
            setChatMessages(newChatMessages)
            await handleChatSubmit(newChatMessages)
        } else {
            await abortAndSubmit(newChatMessages)
        }

    };

    const handleChatSubmit = async (messages) => {

        const appendToBotBubbleMessages = (message) => {
            console.log("message", message)
            setChatMessages(prev => {
                const updated = [...prev];
                if (updated.length > 0) {
                    if (updated[updated.length - 1].type === 'bot') {
                        const lastMessage = updated[updated.length - 1];
                        updated[updated.length - 1] = {
                            ...lastMessage,
                            content: lastMessage.content + message
                        };
                    } else {
                        updated.push({ type: 'bot', content: message, created_time: Date.now() + 1 })
                    }
                }
                return updated;
            });
        }

        setIsLoadingReply(LOADING)

        const abortController = new AbortController();

        try {
            // Add Content-Type header

            const chat = messages.map(message => ({ role: message.type, content: message.content }))

            abortControllerRef.current = abortController;

            console.log("chat", chat)
            const response = await fetch(`http://localhost:9070/v1/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    messages: chat,
                    model: 'Qwen3-0.6B-ONNX',
                    stream: true
                }),
                signal: abortControllerRef.current.signal
            });

            // Check response status
            console.log('Response status:', response.status);
            console.log('Response headers:', [...response.headers.entries()]);

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            // Try to read the initial data differently
            const reader = response.body.getReader();

            // Add initial empty bot message
            setChatMessages(prev => [...prev, { type: 'bot', content: '', created_time: Date.now() + 1 }]);

            let messageContent = ''

            console.log('Starting to read stream...');

            try {
                while (true) {
                    console.log('Reading chunk...');
                    const { done, value } = await reader.read();

                    if (done) {
                        console.log('Stream complete');
                        break;
                    }

                    if (!value || value.length === 0) {
                        console.log('Empty chunk received');
                        continue;
                    }

                    // Log raw chunk to see what we're getting
                    console.log('Raw chunk received:', value);

                    // Decode the chunk
                    const chunk = new TextDecoder().decode(value, { stream: true });
                    console.log('Decoded chunk:', chunk);
                    // Process each line that starts with "data: "
                    const lines = chunk.split('\n').filter(line => line.trim());

                    for (const line of lines) {
                        if (line.startsWith('data: ')) {
                            try {
                                // Extract JSON string after "data: " prefix
                                const jsonStr = line.substring(6);
                                const parsedData = JSON.parse(jsonStr);

                                if (parsedData.choices &&
                                    parsedData.choices[0].delta &&
                                    parsedData.choices[0].delta.content) {

                                    // Extract the actual content
                                    const content = parsedData.choices[0].delta.content;
                                    messageContent += content;

                                    // Send just the content to the UI
                                    appendToBotBubbleMessages(content);
                                }
                            } catch (err) {
                                console.error('Error parsing chunk:', err, line);
                            }
                        }
                    }

                    // Basic handling - just append text for now
                    messageContent += chunk;
                    // event.sender.send('transformers:stream', chunk);
                }
            } catch (readError) {
                console.error('Error reading stream:', readError);
            }

            return { status: 'completed', finalContent: messageContent };
        } catch (error) {
            console.error('Error in transformers:run handler:', error);
            return { status: 'error', message: error.message };
        } finally {
            if (abortController.signal.aborted) {
                setIsLoadingReply(ABORTED)
            } else {
                setIsLoadingReply(COMPLETED)
            }
        }

    }

    const abortAndSubmit = async (messages) => {
        abortControllerRef.current.abort();
        console.log("abortAndSubmit")
        saveChatHistory(messages, selectedChatId, getHistoryName(messages)).then(result => {
            console.log("saveChatHistory result", result)
            //update history list
            fetchHistoryList();
            setIsEditing(false);
        });
        setChatMessages(messages)
        await handleChatSubmit(messages)
    }

    return (
        <div key={index} className="mb-6">
            {/* if bot and think then render think section */}
            <div className={`flex ${message.type === 'user' ? 'justify-end' : 'justify-start'}`}>
                {/* AI Avatar for bot messages */}
                {message.type === 'bot' && (
                    <div className="mt-4 flex-shrink-0 h-8 w-8 rounded-full bg-blue-500 dark:bg-blue-600 flex items-center justify-center mr-2 text-white text-sm font-medium">
                        AI
                    </div>
                )}

                <div className={`rounded-lg p-4 break-words max-w-full ${isEditing && 'w-full'} ${message.type === 'user'
                    ? 'bg-white dark:bg-gray-700 shadow-sm dark:text-gray-200'
                    : 'bg-blue-50 dark:bg-gray-800 dark:text-gray-200'
                    }`}>
                    {message.type === 'bot' ? (
                        message.content.split(/(<think>[\s\S]*?<\/think>)/g).map((part, i) => {
                            if (part.startsWith('<think>') && part.endsWith('</think>')) {
                                // Extract content between <think> tags
                                const thinkContent = part.substring(7, part.length - 8);
                                return (
                                    <details key={i} className="my-2 text-sm">
                                        <summary className="cursor-pointer text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 inline-flex items-center">
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                            </svg>
                                            <span>think complete</span>
                                        </summary>
                                        <div className="italic text-gray-500 dark:text-gray-400 border-l-2 border-gray-300 dark:border-gray-600 pl-2 mt-1 ml-1">
                                            {thinkContent}
                                        </div>
                                    </details>
                                );
                            }
                            return (
                                <ReactMarkdown
                                    key={i}
                                    remarkPlugins={[remarkMath]}
                                    rehypePlugins={[rehypeKatex]}
                                >
                                    {part}
                                </ReactMarkdown>
                            );
                        })
                    ) : isEditing ? (
                        <div className="flex flex-col">
                            <textarea
                                value={editContent}
                                onChange={(e) => setEditContent(e.target.value)}
                                className="w-full focus:outline-none bg-white dark:bg-gray-600 border border-gray-300 dark:border-gray-500 rounded p-2 mb-2 text-gray-800 dark:text-gray-200 resize-none"
                                rows={2}
                                autoFocus
                            />
                            <div className="flex justify-end space-x-2">
                                <button
                                    onClick={handleCancelEdit}
                                    className="px-3 py-1 bg-gray-200 dark:bg-gray-600 text-gray-700 dark:text-gray-300 rounded hover:bg-gray-300 dark:hover:bg-gray-500"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleSaveEdit}
                                    className="px-3 py-1 bg-blue-500 text-white rounded hover:bg-blue-600"
                                >
                                    Save
                                </button>
                            </div>
                        </div>
                    ) : (
                        <ReactMarkdown
                            remarkPlugins={[remarkMath]}
                            rehypePlugins={[rehypeKatex]}
                        >
                            {message.content}
                        </ReactMarkdown>
                    )}
                </div>

                {/* Optional user avatar - uncomment if needed */}
                {
                    message.type === 'user' && (
                        <div className="mt-4 flex-shrink-0 h-8 w-8 rounded-full bg-gray-300 dark:bg-gray-600 flex items-center justify-center ml-2 text-white text-sm font-medium">
                            U
                        </div>
                    )
                }
            </div>

            {/* Reaction buttons placed in a separate div below message */}
            {message.type === 'bot' && (
                <div className="flex mt-2 ml-10 space-x-2">
                    <button className="p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2" />
                        </svg>
                    </button>
                    <button className="p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                        </svg>
                    </button>
                    <button className="p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14 10h4.764a2 2 0 011.789 2.894l-3.5 7A2 2 0 0115.263 21h-4.017c-.163 0-.326-.02-.485-.06L7 20m7-10V5a2 2 0 00-2-2h-.095c-.5 0-.905.405-.905.905a3.61 3.61 0 01-.608 2.006L7 11v9m7-10h-2M7 20H5a2 2 0 01-2-2v-6a2 2 0 012-2h2.5" />
                        </svg>
                    </button>
                    <button className="p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10 14H5.236a2 2 0 01-1.789-2.894l3.5-7A2 2 0 018.736 3h4.018a2 2 0 01.485.06l3.76.94m-7 10v5a2 2 0 002 2h.096c.5 0 .905-.405.905-.904 0-.715.211-1.413.608-2.008L17 13V4m-7 10h2" />
                        </svg>
                    </button>
                </div>
            )}

            {
                message.type === 'user' && (
                    <div className="flex mt-2 mr-10 space-x-2 justify-end">
                        <button className="p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                            </svg>
                        </button>
                        <button
                            className="p-1 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
                            onClick={!isEditing ? handleEditClick : null}
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                            </svg>
                        </button>
                    </div>
                )
            }
        </div>
    )
}

export default function ChatView({ chatMessages, setChatMessages, selectedChatId, setChatHistory }) {

    const fetchHistoryList = async () => {
        const historyNames = await fetchHistoryNamesByPage()

        console.log(historyNames);

        // Sort histories by date in descending order (newest first) before updating state
        const sortedHistories = historyNames.sort((a, b) => b.timestamp - a.timestamp);
        setChatHistory(sortedHistories);
        return sortedHistories;
    };

    const [chatInput, setChatInput] = useState('')
    const chatContainerRef = useRef(null)
    const [isLoadingReply, setIsLoadingReply] = useState(BEGINING)
    const abortControllerRef = useRef(null)

    useEffect(() => {
        console.log("isloading", isLoadingReply)
        if (isLoadingReply === COMPLETED) {
            if (abortControllerRef.current.signal.aborted) {
                return
            }
            saveChatHistory(chatMessages, selectedChatId, getHistoryName(chatMessages)).then(result => {
                console.log("saveChatHistory result", result)
                //update history list
                fetchHistoryList()
                setIsLoadingReply(BEGINING)
            })
        }
    }, [isLoadingReply])

    useEffect(
        () => {
            if (abortControllerRef.current) {
                abortControllerRef.current.abort()
            }

            fetchHistoryById(selectedChatId).then(history => {
                if (history) {
                    setIsLoadingReply(BEGINING)
                    setChatMessages(history.messages)
                }
            })
        },
        [selectedChatId]
    )

    // Function to scroll to bottom of chat
    const scrollToBottom = () => {
        setTimeout(() => {
            if (chatContainerRef.current) {
                chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
            }
        }, 0);
    }

    // Scroll to bottom of chat when messages change
    useEffect(() => {
        scrollToBottom();
    }, [chatMessages]);

    const handleChatSubmit = async () => {
        if (!chatInput.trim()) return

        // Add user message
        const newUserMessage = { type: 'user', content: chatInput, created_time: Date.now() }
        const updatedMessages = [...chatMessages, newUserMessage]
        saveChatHistory(updatedMessages, selectedChatId, getHistoryName(updatedMessages)).then(result => {
            console.log("saveChatHistory result", result)
            //update history list
            fetchHistoryList()
        })
        setChatMessages(updatedMessages)
        setChatInput('')

        const appendToBotBubbleMessages = (message) => {
            console.log("message", message)
            setChatMessages(prev => {
                const updated = [...prev];
                if (updated.length > 0) {
                    if (updated[updated.length - 1].type === 'bot') {
                        const lastMessage = updated[updated.length - 1];
                        updated[updated.length - 1] = {
                            ...lastMessage,
                            content: lastMessage.content + message
                        };
                    } else {
                        updated.push({ type: 'bot', content: message, created_time: Date.now() + 1 })
                    }
                }
                return updated;
            });

            // Scroll to bottom after content update
            scrollToBottom();
        }

        setIsLoadingReply(LOADING)

        try {
            // Add Content-Type header

            const chat = updatedMessages.map(message => ({ role: message.type, content: message.content }))

            abortControllerRef.current = new AbortController();

            console.log("chat", chat)
            const response = await fetch(`http://localhost:9070/v1/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    messages: chat,
                    model: 'Qwen3-0.6B-ONNX',
                    stream: true
                }),
                signal: abortControllerRef.current.signal
            });

            // Check response status
            console.log('Response status:', response.status);
            console.log('Response headers:', [...response.headers.entries()]);

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            // Try to read the initial data differently
            const reader = response.body.getReader();

            // Add initial empty bot message
            setChatMessages(prev => [...prev, { type: 'bot', content: '', created_time: Date.now() + 1 }]);

            let messageContent = ''

            console.log('Starting to read stream...');

            try {
                while (true) {
                    console.log('Reading chunk...');
                    const { done, value } = await reader.read();

                    if (done) {
                        console.log('Stream complete');
                        break;
                    }

                    if (!value || value.length === 0) {
                        console.log('Empty chunk received');
                        continue;
                    }

                    // Log raw chunk to see what we're getting
                    console.log('Raw chunk received:', value);

                    // Decode the chunk
                    const chunk = new TextDecoder().decode(value, { stream: true });
                    console.log('Decoded chunk:', chunk);
                    // Process each line that starts with "data: "
                    const lines = chunk.split('\n').filter(line => line.trim());

                    for (const line of lines) {
                        if (line.startsWith('data: ')) {
                            try {
                                // Extract JSON string after "data: " prefix
                                const jsonStr = line.substring(6);
                                const parsedData = JSON.parse(jsonStr);

                                if (parsedData.choices &&
                                    parsedData.choices[0].delta &&
                                    parsedData.choices[0].delta.content) {

                                    // Extract the actual content
                                    const content = parsedData.choices[0].delta.content;
                                    messageContent += content;

                                    // Send just the content to the UI
                                    appendToBotBubbleMessages(content);
                                }
                            } catch (err) {
                                console.error('Error parsing chunk:', err, line);
                            }
                        }
                    }

                    // Basic handling - just append text for now
                    messageContent += chunk;
                    // event.sender.send('transformers:stream', chunk);
                }
            } catch (readError) {
                console.error('Error reading stream:', readError);
            }

            return { status: 'completed', finalContent: messageContent };
        } catch (error) {
            console.error('Error in transformers:run handler:', error);
            return { status: 'error', message: error.message };
        } finally {
            setIsLoadingReply(COMPLETED)
        }

    }

    const [files, setFiles] = useState([])

    const handleFileUpload = () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.onchange = async (e) => {
            console.log("e.target.files", e.target.files)
            //filter out same file
            const filesToBeAdded = Array.from(e.target.files).filter(
                file => !files.some(f => f.name === file.name)
            ).map(file => ({
                ...file,
                id: crypto.randomUUID().replaceAll("-", ""),
                name: file.name,
                size: file.size,
                type: file.type,
                isSaved: false
            }))

            setFiles(files => [...files, ...filesToBeAdded])

            // Save each file to IndexedDB and collect results
            for (const file of filesToBeAdded) {
                try {

                    const abortController = new AbortController();

                    setFiles(files => files.map(f => f.name === file.name ? { ...f, abortController } : f));

                    // Save file to IndexedDB
                    const savedFileInfo = await saveFile(file, abortController);
                    
                    // Create a display object with original file and saved info
                    setFiles(files => files.map(f => f.name === file.name ? { ...f, id: savedFileInfo.id, name: savedFileInfo.name, isSaved: true } : f));

                } catch (error) {
                    console.error("Failed to save file:", file.name, error);
                }
            }

        };
        input.click();
    }

    return (
        <>
            <div className="flex-1 flex flex-col dark:bg-gray-900 w-full">
                {/* Main chat area */}
                <div className="flex-1 flex flex-col overflow-hidden">
                    {/* Chat messages container with dark theme support */}
                    <div
                        ref={chatContainerRef}
                        className="flex-1 overflow-y-auto bg-gray-50 dark:bg-gray-900 p-6 max-h-[calc(100vh-220px)]"
                    >
                        {chatMessages.map((message, index) => (
                            <ChatBubbles
                                key={index}
                                message={message}
                                index={index}
                                selectedChatId={selectedChatId}
                                chatMessages={chatMessages}
                                setChatMessages={setChatMessages}
                                isLoadingReply={isLoadingReply}
                                setIsLoadingReply={setIsLoadingReply}
                                fetchHistoryList={fetchHistoryList}
                                abortControllerRef={abortControllerRef}
                            />
                        ))}
                    </div>

                    {/* interface when chat message length is 0 */}
                    {chatMessages.length === 0 && (
                        <div className="h-full max-w-[80vw] mx-auto flex flex-col items-center">
                            <div className="text-center mb-1">
                                <div className="w-10 h-10 md:w-20 md:h-20  bg-blue-500 dark:bg-blue-600 rounded-full flex items-center justify-center mx-auto mb-4">
                                    <span className="text-white text-xl md:text-3xl">🐱</span>
                                </div>
                                <h1 className="text-lg md:text-2xl font-bold text-gray-800 dark:text-gray-200 mb-2">Welcome to Meowssenger</h1>
                                <p className="text-gray-600 dark:text-gray-400 text-sm md:text-m">How can I help you today?</p>
                            </div>

                            <div className="max-h-[50%] overflow-auto grid grid-cols-1 md:grid-cols-2 gap-4 w-full max-w-3xl mb-2 pb-2">
                                {[
                                    {
                                        name: "Tell me about yourself",
                                        label: "Learn about Meowssenger's capabilities"
                                    },
                                    {
                                        name: "How do you work?",
                                        label: "Learn about the technology behind Meowssenger"
                                    },
                                    {
                                        name: "What can you help me with?",
                                        label: "Discover the ways I can assist you"
                                    },
                                    {
                                        name: "Tell me a cat fact",
                                        label: "Learn something interesting about cats"
                                    }
                                ].map((suggestion) => (
                                    <div key={suggestion.name} onClick={() => setChatInput(suggestion.name)}
                                        className="bg-white dark:bg-gray-700 p-2 md:p-4 w-full rounded-lg border border-gray-200 dark:border-gray-600 shadow-sm cursor-pointer hover:shadow-md transition-shadow">
                                        <h3 className="font-medium text-gray-800 dark:text-gray-200 mb-1 text-sm md:text-m">{suggestion.name}</h3>
                                        <p className="text-xs text-gray-500 dark:text-gray-400 md:text-sm">{suggestion.label}</p>
                                    </div>
                                ))}
                            </div>

                            <div className="max-w-3xl w-full">
                                <div className="flex items-center rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 w-full p-2">
                                    <input
                                        type="text"
                                        value={chatInput}
                                        onChange={(e) => setChatInput(e.target.value)}
                                        placeholder="Message Meow"
                                        className="flex-grow bg-transparent outline-none px-2 text-gray-800 dark:text-gray-200 placeholder-gray-500 dark:placeholder-gray-400"
                                    />
                                    <div className="flex items-center space-x-2 ml-2">
                                        <button className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300 p-1">
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                                <path fillRule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clipRule="evenodd" />
                                            </svg>
                                        </button>
                                        <button
                                            type="submit"
                                            onClick={isLoadingReply !== BEGINING
                                                ? () => {
                                                    if (abortControllerRef.current) {
                                                        abortControllerRef.current.abort();
                                                        saveChatHistory(chatMessages, selectedChatId, getHistoryName(chatMessages)).then(result => {
                                                            console.log("saveChatHistory result", result)
                                                            //update history list
                                                            fetchHistoryList()
                                                            setIsLoadingReply(BEGINING)
                                                        })
                                                    }
                                                }
                                                : handleChatSubmit
                                            }
                                            className="bg-blue-500 dark:bg-gray-600 hover:bg-blue-600 text-white py-1 px-2 rounded-md flex items-center"
                                        >
                                            <span className="mr-1">{isLoadingReply !== BEGINING ? "Stop" : "Send"}</span>
                                            {isLoadingReply !== BEGINING ? (
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8 7a1 1 0 00-1 1v4a1 1 0 001 1h4a1 1 0 001-1V8a1 1 0 00-1-1H8z" clipRule="evenodd" />
                                                </svg>
                                            ) : (
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                                    <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
                                                </svg>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Input area with dark theme support - only show when messages exist */}
                    {chatMessages.length > 0 && (
                        <div className="bg-white dark:bg-gray-900 p-4 border-t border-gray-200 dark:border-gray-700">
                            {/* Display attached files */}
                            {files.length > 0 && (
                                <div className="mb-1 pb-2 flex flex-row mx-auto space-x-1 overflow-scroll">
                                    {files.map((file, index) => {
                                        // Determine file type
                                        const fileType = file.type.split('/')[0];
                                        const fileExtension = file.name.split('.').pop().toLowerCase();

                                        // Set icon based on file type
                                        let icon = (
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                                            </svg>
                                        );

                                        let bgColor = "bg-gray-100";

                                        if (fileType === 'image') {
                                            icon = (
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                                </svg>
                                            );
                                            bgColor = "bg-green-50";
                                        } else if (fileType === 'audio') {
                                            icon = (
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-purple-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                                                </svg>
                                            );
                                            bgColor = "bg-purple-50";
                                        } else if (fileType === 'video') {
                                            icon = (
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                                </svg>
                                            );
                                            bgColor = "bg-red-50";
                                        } else if (fileType === 'application' && ['pdf', 'doc', 'docx', 'txt', 'rtf'].includes(fileExtension)) {
                                            icon = (
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                                </svg>
                                            );
                                            bgColor = "bg-blue-50";
                                        }

                                        return (
                                            <div key={index} className={`${bgColor} flex-shrink-0 flex-row dark:bg-gray-700 rounded-lg overflow-hidden shadow-sm border border-gray-200 dark:border-gray-600 flex flex-col ${file.isSaved ? 'opacity-100' : 'opacity-50'}`}>
                                                <div className="p-1 flex-grow flex flex-row items-center justify-center">
                                                    {icon}
                                                    <div className="mt-2 text-center">
                                                        <p className="text-sm font-medium text-gray-700 dark:text-gray-300 truncate max-w-full" title={file.name}>
                                                            {file.name.length > 15 ? file.name.substring(0, 12) + '...' : file.name}
                                                        </p>
                                                        <p className="text-xs text-gray-500 dark:text-gray-400">
                                                            {(file.size / 1024).toFixed(1)} KB
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="flex justify-end p-1">
                                                    <button
                                                        onClick={() => {
                                                            setFiles(files.filter((_, i) => i !== index))
                                                            if(file.abortController) {
                                                                console.log("aborting file upload", file.name)
                                                                file.abortController.abort()
                                                            }
                                                        }}
                                                        className="text-gray-400 hover:text-red-500 focus:outline-none">
                                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                                            <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                                                        </svg>
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            <div className="max-w-3xl mx-auto flex flex-col">
                                {/* First row: textarea for input */}
                                <div className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 w-full p-2 mb-2">
                                    <textarea
                                        value={chatInput}
                                        onChange={(e) => setChatInput(e.target.value)}
                                        placeholder={isLoadingReply !== BEGINING ? "Thinking..." : "Message Meow"}
                                        rows="1"
                                        disabled={isLoadingReply !== BEGINING}
                                        className="w-full bg-transparent outline-none px-2 text-gray-800 dark:text-gray-200 placeholder-gray-500 dark:placeholder-gray-400 resize-none"
                                    />
                                </div>

                                {/* Second row: functional buttons */}
                                <div className="flex justify-between items-center">
                                    <div className="flex items-center space-x-3">
                                        <button
                                            onClick={handleFileUpload}
                                            className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300 p-1">
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                                <path fillRule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clipRule="evenodd" />
                                            </svg>
                                        </button>
                                        <button className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300 p-1">
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                                <path d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zM5 11a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zM11 5a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zM14 11a1 1 0 011 1v1h1a1 1 0 110 2h-1v1a1 1 0 11-2 0v-1h-1a1 1 0 110-2h1v-1a1 1 0 011-1z" />
                                            </svg>
                                        </button>
                                    </div>
                                    <button
                                        type="submit"
                                        onClick={isLoadingReply !== BEGINING
                                            ? () => {
                                                if (abortControllerRef.current) {
                                                    abortControllerRef.current.abort();
                                                    saveChatHistory(chatMessages, selectedChatId, getHistoryName(chatMessages)).then(result => {
                                                        console.log("saveChatHistory result", result)
                                                        //update history list
                                                        fetchHistoryList()
                                                        setIsLoadingReply(BEGINING)
                                                    })
                                                }
                                            }
                                            : handleChatSubmit
                                        }
                                        className="bg-blue-500 dark:bg-gray-600 hover:bg-blue-600 text-white py-1 px-2 rounded-md flex items-center"
                                    >
                                        <span className="mr-1">{isLoadingReply !== BEGINING ? "Stop" : "Send"}</span>
                                        {isLoadingReply !== BEGINING ? (
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8 7a1 1 0 00-1 1v4a1 1 0 001 1h4a1 1 0 001-1V8a1 1 0 00-1-1H8z" clipRule="evenodd" />
                                            </svg>
                                        ) : (
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                                <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
                                            </svg>
                                        )}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </>
    )
}