// main.js

// Global variables
let rawData = [];
let industries = [];
const width = 800; // Increased width for better visibility in isolation
const height = 500;
const margin = { top: 20, right: 30, bottom: 80, left: 60 }; // Increased bottom margin for labels

// Load Data
const p1 = d3.csv("startup_funding_dataset.csv");

p1.then((data) => {
    // 1. Data Parsing
    data.forEach(d => {
        d.AmountRaised = +d["Amount Raised (USD)"];
        d.Employees = +d["Number of Employees"];
        d.Date = new Date(d["Funding Date"]);
        d.Year = d.Date.getFullYear();
    });

    rawData = data;

    // 2. Initialize Filters
    initFilters();

    // 3. Initial Draw
    updateCharts();

}).catch(error => {
    console.error("Error loading Data:", error);
    document.querySelector(".container").innerHTML += `<p style='color:red; text-align:center;'>Error loading data. Ensure local server is running.</p>`;
});


function initFilters() {
    // 1. Industry Filter
    industries = Array.from(new Set(rawData.map(d => d.Industry))).sort();
    const indSelect = d3.select("#industry-select");
    indSelect.selectAll("option.ind-opt")
        .data(industries)
        .enter()
        .append("option")
        .attr("class", "ind-opt")
        .attr("value", d => d)
        .text(d => d);

    // 2. Country Filter
    const countries = Array.from(new Set(rawData.map(d => d.Country))).sort();
    const ctrySelect = d3.select("#country-select");
    ctrySelect.selectAll("option.ctry-opt")
        .data(countries)
        .enter()
        .append("option")
        .attr("class", "ctry-opt")
        .attr("value", d => d)
        .text(d => d);

    // Event Listeners
    indSelect.on("change", updateCharts);
    ctrySelect.on("change", updateCharts);
    d3.select("#year-min").on("input", updateCharts);
    d3.select("#year-max").on("input", updateCharts);
    d3.select("#maturity-group-by").on("change", () => {
        updateCharts();
    });
}

function getFilteredData() {
    const minYear = +d3.select("#year-min").property("value");
    const maxYear = +d3.select("#year-max").property("value");

    // Update Label
    const realMin = Math.min(minYear, maxYear);
    const realMax = Math.max(minYear, maxYear);
    d3.select("#year-val").text(`${realMin} - ${realMax}`);

    // Get selected industries
    const selIndOpts = d3.select("#industry-select").node().selectedOptions;
    const selectedInds = Array.from(selIndOpts).map(o => o.value);
    const useAllInds = selectedInds.includes("all") || selectedInds.length === 0;

    // Get selected countries
    const selCtryOpts = d3.select("#country-select").node().selectedOptions;
    const selectedCtrys = Array.from(selCtryOpts).map(o => o.value);
    const useAllCtrys = selectedCtrys.includes("all") || selectedCtrys.length === 0;

    return rawData.filter(d => {
        const yearMatch = d.Year >= realMin && d.Year <= realMax;
        const indMatch = useAllInds || selectedInds.includes(d.Industry);
        const ctryMatch = useAllCtrys || selectedCtrys.includes(d.Country);
        return yearMatch && indMatch && ctryMatch;
    });
}

function updateCharts() {
    const data = getFilteredData();
    if(data.length === 0) return;

    try { 
        drawMaturityBarChart(data); 
        generateInsights(data);
    } catch(e) { console.error("Chart 1 Error", e); }
}

function generateInsights(data) {
    const container = document.getElementById("insights-content");
    container.innerHTML = "";

    if (!data || data.length === 0) {
        container.innerHTML = "<p>No data available for the current selection.</p>";
        return;
    }

    // 1. Basic Stats
    const totalStartups = data.length;
    const totalFunding = d3.sum(data, d => d.AmountRaised);
    
    // 2. Group By Logic
    const groupKey = d3.select("#maturity-group-by").property("value") || "Country";
    const groups = d3.rollup(data, v => ({
        count: v.length,
        funding: d3.sum(v, d => d.AmountRaised),
        avgFunding: d3.mean(v, d => d.AmountRaised)
    }), d => d[groupKey]);

    const sortedGroups = Array.from(groups).sort((a, b) => b[1].count - a[1].count);
    const topGroup = sortedGroups[0];

    // 3. Stage Analysis
    const stages = d3.rollup(data, v => v.length, d => d["Funding Stage"]);
    const sortedStages = Array.from(stages).sort((a, b) => b[1] - a[1]);
    const topStage = sortedStages[0];

    // Build HTML
    let html = `
        <div class="insight-item">
            <span class="insight-metric">Summary</span>
            Showing <strong>${totalStartups}</strong> startups raising a total of <strong>$${d3.format(".2s")(totalFunding).replace("G", "B")}</strong>.
        </div>
        <div class="insight-item">
            <span class="insight-metric">Dominant ${groupKey}</span>
            <strong>${topGroup[0]}</strong> leads with ${topGroup[1].count} startups ($${d3.format(".2s")(topGroup[1].funding).replace("G", "B")}).
        </div>
        <div class="insight-item">
            <span class="insight-metric">Funding Stage</span>
            Most startups are in the <strong>${topStage[0]}</strong> stage (${Math.round(topStage[1]/totalStartups*100)}%).
        </div>
    `;

    // 4. Comparative Note (Context Awareness)
    let note = "";
    if (groupKey === "Country") {
        if (sortedGroups.length > 2) {
             const leader = sortedGroups[0];
             const runnerUp = sortedGroups[1];
             const diff = Math.round((leader[1].count / runnerUp[1].count) * 10) / 10;
             note = `${leader[0]} has ${diff}x more active startups than ${runnerUp[0]} in this view.`;
        }
    } else {
        // Industry View
        if (topStage[0] === "Seed" || topStage[0] === "Series A") {
            note = "This sector is dominated by early-stage funding, indicating high innovation but higher risk.";
        } else {
            note = "This sector shows significant late-stage consolidation (Series C/IPO).";
        }
    }

    if (note) {
        html += `
        <div class="insight-item" style="border-left: 3px solid #f39c12; padding-left: 10px;">
            <span class="insight-metric">Observation</span>
            ${note}
        </div>`;
    }

    container.innerHTML = html;
}

// ---------------------------------------------------------
// Chart 1: Ecosystem Maturity (Stacked Bar: Industry/Country vs Count of Stages)
// ---------------------------------------------------------
function drawMaturityBarChart(data) {
    const container = d3.select("#chart-bar-stages");
    container.html(""); // Clear

    // Get grouping key
    const groupKey = d3.select("#maturity-group-by").property("value") || "Country";

    const svg = container.append("svg")
        .attr("viewBox", `0 0 ${width} ${height}`)
        .append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);
    
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    // Group by Key (Country or Industry) and Stage
    const groups = d3.group(data, d => d[groupKey]);
    const groupNames = Array.from(groups.keys()).sort();
    const stages = ["Seed", "Series A", "Series B", "Series C", "IPO"]; // Order matters

    // Prepare data for stack
    const stackData = groupNames.map(name => {
        const row = { keyName: name }; // e.g., "India" or "AI"
        const g = groups.get(name);
        const stageCounts = d3.rollup(g, v => v.length, d => d["Funding Stage"]);
        const stageSums = d3.rollup(g, v => d3.sum(v, d => d.AmountRaised), d => d["Funding Stage"]);

        stages.forEach(stage => {
            row[stage] = stageCounts.get(stage) || 0;
            row[`${stage}_amt`] = stageSums.get(stage) || 0;
        });
        return row;
    });

    const stack = d3.stack().keys(stages);
    const series = stack(stackData);

    // Scales
    const x = d3.scaleBand()
        .domain(groupNames)
        .range([0, innerWidth])
        .padding(0.2);

    const y = d3.scaleLinear()
        .domain([0, d3.max(series, d => d3.max(d, d => d[1])) || 10]) // Fallback if max is 0
        .nice()
        .range([innerHeight, 0]);

    const color = d3.scaleOrdinal()
        .domain(stages)
        .range(d3.schemeTableau10);

    // Axes
    svg.append("g")
        .attr("transform", `translate(0,${innerHeight})`)
        .call(d3.axisBottom(x))
        .selectAll("text")
        .attr("transform", "rotate(-25)")
        .style("text-anchor", "end")
        .style("font-size", "12px"); // Slightly larger text

    svg.append("g")
        .call(d3.axisLeft(y));

    // Bars
    svg.selectAll("g.layer")
        .data(series)
        .join("g")
        .attr("class", "layer")
        .attr("fill", d => color(d.key))
        .selectAll("rect")
        .data(d => d.map(item => { 
            // Pass the stage key down to the rect data for easier access
            item.seriesKey = d.key; 
            return item; 
        }))
        .join("rect")
        .attr("x", d => x(d.data.keyName))
        .attr("y", d => y(d[1]))
        .attr("height", d => y(d[0]) - y(d[1]))
        .attr("width", x.bandwidth())
        .on("mouseover", function(event, d) {
            const tooltip = d3.select("#tooltip");
            const count = d[1] - d[0];
            const amount = d.data[`${d.seriesKey}_amt`] || 0;
            
            tooltip.transition().duration(200).style("opacity", 1);
            tooltip.html(`
                <div style="font-size: 1.1em; margin-bottom: 5px; border-bottom: 1px solid #ddd; padding-bottom: 3px;">
                    <strong>${d.data.keyName}</strong>
                </div>
                <div style="display: flex; align-items: center; margin-bottom: 3px;">
                    <span style="display:inline-block; width:12px; height:12px; background:${color(d.seriesKey)}; margin-right:8px; border:1px solid #333;"></span>
                    <span>${d.seriesKey}</span>
                </div>
                <div><strong>Count:</strong> ${count}</div>
                <div><strong>Funding:</strong> $${d3.format(".2s")(amount).replace('G', 'B')}</div>
            `)
            .style("left", (event.pageX + 15) + "px")
            .style("top", (event.pageY - 28) + "px");
            
            d3.select(this).style("opacity", 0.7).style("stroke", "#333").style("stroke-width", "1px");
        })
        .on("mousemove", function(event) {
            d3.select("#tooltip")
                .style("left", (event.pageX + 10) + "px")
                .style("top", (event.pageY - 28) + "px");
        })
        .on("mouseout", function() {
            d3.select("#tooltip").transition().duration(500).style("opacity", 0);
            d3.select(this).style("opacity", 1).style("stroke", "none");
        });

    // Legend
    const legend = svg.append("g")
        .attr("class", "legend")
        .attr("transform", `translate(${innerWidth - 100}, 0)`);

    // Add white background for readability
    legend.append("rect")
        .attr("width", 100)
        .attr("height", stages.length * 20 + 10)
        .attr("fill", "rgba(255,255,255,0.9)")
        .attr("stroke", "#ccc")
        .attr("x", -5)
        .attr("y", -5);

    stages.slice().reverse().forEach((stage, i) => {
        const lg = legend.append("g")
            .attr("transform", `translate(0, ${i * 20})`);
        
        lg.append("rect")
            .attr("x", 0)
            .attr("width", 15)
            .attr("height", 15)
            .attr("fill", color(stage));
        
        lg.append("text")
            .attr("x", 20)
            .attr("y", 12)
            .text(stage);
    });
}
